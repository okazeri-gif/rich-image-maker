// 確認用の配るサーバー。リポジトリの写し（一時フォルダ）を配り、同じサーバーの /__gh/ に「にせのGitHub」を持つ。
// 画面の「保存」をテストするとき、本物のリポジトリには何も書き込まない：
//   にせのGitHubへのコミットは、写しのフォルダの中のファイルになる（＝push されたのと同じ）。
//   actions() を呼ぶと、写しの中で build_manifest.py を走らせる（＝GitHub Actions が一覧を作り直して、公開ページが追いついたのと同じ）。
// 使う側：scripts/uitest.mjs・scripts/check.mjs（kit・manual）

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
export const TEST_TOKEN = 'github_pat_TEST_ONLY';
const gitSha = (type, buf) => crypto.createHash('sha1').update(`${type} ${buf.length}\0`).update(buf).digest('hex');

export async function startDev() {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'rim-site-'));
  for (const f of ['index.html', 'manual.html', 'app', 'templates', 'assets', 'out', 'docs/manual', 'scripts/build_manifest.py', 'scripts/render_presets.mjs']) {
    if (fs.existsSync(path.join(ROOT, f))) fs.cpSync(path.join(ROOT, f), path.join(site, f), { recursive: true });
  }
  // ---- にせのGitHub（git のデータAPIの、画面が使う6つ＋ファイルを1つ読む contents） ----
  // remote：GitHub にだけある新しい中身（パス→文字）。別のブラウザで保存した直後のまね（公開ページ＝写しのフォルダは古いまま）。コミットでそのパスが変わったら消える
  // failContents：contents の読み込みを、その回数だけ失敗（500）させる
  const gh = { blobs: new Map(), trees: new Map(), commits: new Map(), head: '', log: [], failPatch: 0, failContents: 0, remote: new Map(), calls: [] };
  gh.trees.set('t0', new Map());
  gh.commits.set('c0', { tree: 't0', message: 'はじめ' });
  gh.head = 'c0';
  const applyHead = (prev, next) => {
    const a = gh.trees.get(gh.commits.get(prev).tree), b = gh.trees.get(gh.commits.get(next).tree);
    const changed = [];
    for (const [p, sha] of b) if (a.get(p) !== sha) { const file = path.join(site, p); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, gh.blobs.get(sha)); changed.push(p); gh.remote.delete(p); }
    for (const p of a.keys()) if (!b.has(p)) { fs.rmSync(path.join(site, p), { force: true }); changed.push(`（削除）${p}`); }
    gh.log.push({ message: gh.commits.get(next).message, files: changed });
  };
  const api = (req, res, url, body) => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const m = /^\/__gh\/repos\/[^/]+\/[^/]+\/git\/(.*)$/.exec(url.pathname);
    const mc = /^\/__gh\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/.exec(url.pathname);
    gh.calls.push(`${req.method} ${m ? m[1].replace(/[0-9a-f]{40}/, '…') : mc ? `contents/${decodeURIComponent(mc[1])}` : url.pathname}`);
    if (req.headers.authorization !== `Bearer ${TEST_TOKEN}`) return send(401, { message: 'Bad credentials' });
    if (mc && req.method === 'GET') {
      if (gh.failContents > 0) { gh.failContents--; return send(500, { message: 'Server Error' }); }
      const rel = mc[1].split('/').map(decodeURIComponent).join('/');
      const file = path.join(site, rel);
      if (!file.startsWith(site + path.sep)) return send(404, { message: 'Not Found' });
      const buf = gh.remote.has(rel) ? Buffer.from(gh.remote.get(rel), 'utf8') : fs.existsSync(file) ? fs.readFileSync(file) : null;
      if (!buf) return send(404, { message: 'Not Found' });
      // 本物と同じく、base64 を60文字ごとに改行して返す
      return send(200, { type: 'file', encoding: 'base64', path: rel, sha: gitSha('blob', buf), size: buf.length, content: buf.toString('base64').replace(/.{60}/g, '$&\n') });
    }
    if (!m) return send(404, { message: 'Not Found' });
    const [what, ...rest] = m[1].split('/');
    if (req.method === 'GET' && what === 'ref') return send(200, { ref: `refs/${rest.join('/')}`, object: { sha: gh.head } });
    if (req.method === 'GET' && what === 'commits') { const c = gh.commits.get(rest[0]); return c ? send(200, { sha: rest[0], tree: { sha: c.tree } }) : send(404, {}); }
    if (req.method === 'POST' && what === 'blobs') { const buf = Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8'); const sha = gitSha('blob', buf); gh.blobs.set(sha, buf); return send(201, { sha }); }
    if (req.method === 'POST' && what === 'trees') {
      const base = gh.trees.get(body.base_tree);
      if (!base) return send(422, { message: 'base_tree' });
      const t = new Map(base);
      for (const e of body.tree) {
        if (e.sha === null) { if (!t.has(e.path) && !fs.existsSync(path.join(site, e.path))) return send(422, { message: 'path does not exist' }); t.delete(e.path); t.set(`\0del:${e.path}`, 'x'); } else t.set(e.path, e.sha);
      }
      const sha = gitSha('tree', Buffer.from(JSON.stringify([...t])));
      gh.trees.set(sha, t);
      return send(201, { sha });
    }
    if (req.method === 'POST' && what === 'commits') { const sha = gitSha('commit', Buffer.from(JSON.stringify(body) + gh.commits.size)); gh.commits.set(sha, { tree: body.tree, message: body.message, parents: body.parents }); return send(201, { sha }); }
    if (req.method === 'PATCH' && what === 'refs') {
      if (gh.failPatch > 0) { gh.failPatch--; return send(422, { message: 'Update is not a fast forward' }); }
      const c = gh.commits.get(body.sha);
      if (!c || c.parents[0] !== gh.head) return send(422, { message: 'Update is not a fast forward' });
      const prev = gh.head;
      gh.head = body.sha;
      // 消したファイルの印（\0del:）を、写しのフォルダから消して、木からも外す
      const t = gh.trees.get(c.tree);
      for (const k of [...t.keys()]) if (k.startsWith('\0del:')) { fs.rmSync(path.join(site, k.slice(5)), { force: true }); t.delete(k); gh.log.pendingDel = (gh.log.pendingDel || []).concat(k.slice(5)); }
      applyHead(prev, body.sha);
      if (gh.log.pendingDel) { gh.log[gh.log.length - 1].files.push(...gh.log.pendingDel.map((p) => `（削除）${p}`)); delete gh.log.pendingDel; }
      return send(200, { object: { sha: gh.head } });
    }
    return send(404, { message: 'Not Found' });
  };
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400).end(); return; }
    if (url.pathname.startsWith('/__gh/')) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => { let body = null; try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null; } catch (e) { /* 空 */ } api(req, res, url, body); });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.join(site, rel);
    if (!file.startsWith(site + path.sep)) { res.writeHead(403).end(); return; }
    if (!fs.existsSync(file) && fs.existsSync(file.normalize('NFD'))) file = file.normalize('NFD');
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  return {
    base, site, gh,
    api: `${base}__gh`,
    // GitHub Actions の代わり：写しの中で一覧（manifest）とサムネイルを作り直す
    actions: () => execFileSync('python3', [path.join(site, 'scripts', 'build_manifest.py')], { stdio: 'ignore' }),
    close: () => { server.close(); fs.rmSync(site, { recursive: true, force: true }); },
  };
}
