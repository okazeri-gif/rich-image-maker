// 文言セット（assets/案件のid/presets/名前.json）を、実寸のPNGとJPEGにして out/案件のid/名前.png・名前.jpg に置く。
// JPEGは軽い（PNGの数分の1）。型に重さの上限（リッチメニューの1MB）があれば、収まるまで画質を下げる。
// 公開先では https://…/rich-image-maker/out/案件のid/名前.png で、画面を触らずに画像を受け取れる。
//
// 使い方（リポジトリの直下で）：
//   PW_DIR=/path/to/node_modules/の親 node scripts/render_presets.mjs          ← 新しい・変わったものだけ
//   PW_DIR=… node scripts/render_presets.mjs --all                             ← 全部作り直す
// playwright-core と Chrome が要る。配るサーバーはこの中で立てる（python3 -m http.server は要らない）。
// push のあとは GitHub Actions（.github/workflows/manifest.yml）が同じものを走らせる。
//
// 「変わった」の見分け：文言セット（名前＝title はのぞく）・案件のトンマナ（project.json）・案件の画像と書体・型・app/ の中身から印（ハッシュ）を作り、
// out/stamps.json に書いておく。印が同じで PNG と JPEG があれば作り直さない。

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'assets');
const OUT = path.join(ROOT, 'out');
const STAMPS = path.join(OUT, 'stamps.json');
const ALL = process.argv.includes('--all');
const IMG = /\.(jpe?g|png|webp|svg)$/i;
const nfc = (s) => s.normalize('NFC');

// ---------- 何を作るか ----------
const sha = (h, file) => { h.update(`\n${path.relative(ROOT, file)}\n`); h.update(fs.readFileSync(file)); };
const common = ['index.html', ...fs.readdirSync(path.join(ROOT, 'app')).sort().map((f) => `app/${f}`)].map((f) => path.join(ROOT, f));

const jobs = [];
for (const pid of fs.readdirSync(ASSETS).sort()) {
  const dir = path.join(ASSETS, pid);
  const pdir = path.join(dir, 'presets');
  if (pid.startsWith('.') || pid.startsWith('_') || !fs.existsSync(pdir) || !fs.statSync(pdir).isDirectory()) continue;
  for (const f of fs.readdirSync(pdir).sort()) {
    if (!f.endsWith('.json') || f.startsWith('.')) continue;
    const file = path.join(pdir, f);
    const key = `${nfc(pid)}/${nfc(f.slice(0, -5))}`;
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.log(`× ${key}：JSONの書き方がまちがっています（${e.message}）`); process.exitCode = 1; continue; }
    const tdir = path.join(ROOT, 'templates', String(data.template));
    if (!data.template || !fs.existsSync(path.join(tdir, 'template.json'))) { console.log(`× ${key}：型「${data.template}」がありません`); process.exitCode = 1; continue; }
    const h = crypto.createHash('sha1');
    // 文言セットは、名前（title）をぬいた中身で見る（名前を変えただけでは作り直さない。画像に名前は出ない）
    const bare = { ...data };
    delete bare.title;
    h.update(`\n${path.relative(ROOT, file)}\n`);
    h.update(JSON.stringify(bare));
    for (const c of common) sha(h, c);
    for (const t of ['template.json', 'template.html', 'template.css']) sha(h, path.join(tdir, t));
    if (fs.existsSync(path.join(dir, 'project.json'))) sha(h, path.join(dir, 'project.json'));
    for (const a of fs.readdirSync(dir).sort()) if (IMG.test(a) && !a.startsWith('.')) sha(h, path.join(dir, a));
    // 自分で入れた書体（assets/案件のid/fonts/）
    if (fs.existsSync(path.join(dir, 'fonts'))) for (const a of fs.readdirSync(path.join(dir, 'fonts')).sort()) if (!a.startsWith('.')) sha(h, path.join(dir, 'fonts', a));
    jobs.push({ pid: nfc(pid), id: nfc(f.slice(0, -5)), key, stamp: h.digest('hex'), png: path.join(OUT, pid, `${f.slice(0, -5)}.png`), jpg: path.join(OUT, pid, `${f.slice(0, -5)}.jpg`) });
  }
}

let stamps = {};
try { stamps = JSON.parse(fs.readFileSync(STAMPS, 'utf8')); } catch (e) { /* はじめて */ }
const done = (j) => fs.existsSync(j.png) && fs.existsSync(j.jpg);
const todo = jobs.filter((j) => ALL || stamps[j.key] !== j.stamp || !done(j));

// 文言セットが消えた画像は片づける
const keep = new Set(jobs.flatMap((j) => [j.png, j.jpg]));
let removed = 0;
if (fs.existsSync(OUT)) {
  for (const pid of fs.readdirSync(OUT)) {
    const d = path.join(OUT, pid);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d)) if (/\.(png|jpg)$/.test(f) && !keep.has(path.join(d, f))) { fs.unlinkSync(path.join(d, f)); removed++; console.log(`片づけ out/${pid}/${f}`); }
    if (!fs.readdirSync(d).length) fs.rmdirSync(d);
  }
}
const saveStamps = () => {
  const next = {};
  for (const j of jobs) if (stamps[j.key] && done(j)) next[j.key] = stamps[j.key];
  if (!jobs.length) { if (fs.existsSync(STAMPS)) fs.unlinkSync(STAMPS); if (fs.existsSync(OUT) && !fs.readdirSync(OUT).length) fs.rmdirSync(OUT); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const text = `${JSON.stringify(next, null, 2)}\n`;
  if (!fs.existsSync(STAMPS) || fs.readFileSync(STAMPS, 'utf8') !== text) fs.writeFileSync(STAMPS, text);
};

if (!todo.length) {
  saveStamps();
  console.log(`文言セット${jobs.length}個：できあがりの画像は最新です${removed ? `（${removed}枚を片づけ）` : ''}`);
  process.exit(process.exitCode || 0);
}

// ---------- 配る（このリポジトリを、そのまま） ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400).end(); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  // macOS はファイル名を分解した形（NFD）で持つことがあるので、無ければそちらも見る
  if (!fs.existsSync(file) && fs.existsSync(file.normalize('NFD'))) file = file.normalize('NFD');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- 書き出す ----------
const require = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : { channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });

let failed = 0;
for (const j of todo) {
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('requestfailed', (r) => errs.push(`読めない: ${r.url()}`));
  try {
    await page.goto(`${BASE}?project=${encodeURIComponent(j.pid)}&preset=${encodeURIComponent(j.id)}`);
    await page.evaluate(() => window.RIM.ready);
    const st = await page.evaluate(() => ({ preset: window.RIM.S.preset, err: window.RIM.S.presetError || '', notes: window.RIM.S.presetNotes }));
    if (st.preset !== j.id) throw new Error(st.err || '文言セットが入りませんでした');
    // フォントが1つでも届いていないと、代わりの字で書き出されてしまう。届くまで待って確かめる
    const fonts = await page.evaluate(async () => {
      await window.RIM.S.fontsReady;
      const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
      const miss = [];
      for (const [fam, ws] of Object.entries(window.RIM.S.fonts || window.RIM.S.tpl.def.fonts || {})) {
        for (const w of ws) if (!document.fonts.check(`${w} 40px "${fam}"`, root.textContent)) miss.push(`${fam} ${w}`);
      }
      return { miss, css: window.RIM.S.fontCss.length };
    });
    if (!fonts.css || fonts.miss.length) throw new Error(`フォントが届いていません（${fonts.miss.join('、') || 'フォントの一覧が空'}）`);
    const data = await page.evaluate(async () => {
      const blob = await window.RIM.makePng();
      return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
    });
    const buf = Buffer.from(data.split(',')[1], 'base64');
    const size = await page.evaluate(() => window.RIM.S.size);
    if (buf.readUInt32BE(16) !== size.w || buf.readUInt32BE(20) !== size.h) throw new Error('実寸になっていません');
    if (errs.length) throw new Error(errs.join(' / '));
    const warns = await page.evaluate(() => window.RIM.warns());
    fs.mkdirSync(path.dirname(j.png), { recursive: true });
    // JPEG（画面の「JPEGをダウンロード」と同じ）
    const jp = await page.evaluate(async () => {
      const r = await window.RIM.makeJpeg();
      const data = await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(r.blob); });
      return { data, quality: r.quality, fits: r.fits, max: window.RIM.S.tpl.def.maxBytes || 0 };
    });
    const jbuf = Buffer.from(jp.data.split(',')[1], 'base64');
    if (jbuf[0] !== 0xff || jbuf[1] !== 0xd8) throw new Error('JPEGになっていません');
    if (!jp.fits) throw new Error(`JPEGが重さの上限（${Math.round(jp.max / 1000)}KB）に収まりません（${Math.round(jbuf.length / 1000)}KB）`);
    fs.writeFileSync(j.png, buf);
    fs.writeFileSync(j.jpg, jbuf);
    stamps[j.key] = j.stamp;
    const notes = [...(st.notes || []), ...(warns.length ? [`長すぎます：${warns.join('・')}`] : [])];
    console.log(`○ out/${j.key}.png  ${size.w}×${size.h}・${Math.round(buf.length / 1000)}KB ／ .jpg ${Math.round(jbuf.length / 1000)}KB（画質${jp.quality}${jp.max ? '・上限に収まる' : ''}）${notes.length ? `  注意：${notes.join('／')}` : ''}`);
  } catch (e) {
    failed++;
    console.log(`× ${j.key}：${e.message}`);
  }
  await page.close();
}
await browser.close();
server.close();
saveStamps();
console.log(`\n文言セット${jobs.length}個のうち、書き出し${todo.length - failed}枚・失敗${failed}枚`);
process.exit(failed || process.exitCode ? 1 : 0);
