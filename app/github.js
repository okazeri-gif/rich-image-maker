// GitHub への保存。画面の「保存」は、ブラウザからこのリポジトリに直接コミットする。
// 鍵（fine-grained personal access token。このリポジトリの Contents: Read and write だけ）は、
// 「設定」で貼ったブラウザの中（localStorage）だけに置く。リポジトリ・ファイル・ログには書かない。
// 鍵を送る先は api.github.com だけ。外の部品（他社のスクリプト）は使わない。

const TOKEN_KEY = 'rim.token';
const DEFAULT = { api: 'https://api.github.com', owner: 'okazeri-gif', repo: 'rich-image-maker', branch: 'main' };
const isLocal = () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

// 保存先。公開ページ（〇〇.github.io/リポジトリ名/）では、URLから決まる。
// 手元（localhost）のときだけ、テスト用に localStorage の rim.gh で向け先を変えられる（にせのGitHub・テスト用のブランチ）。
// 公開ページでは向け先を変えられない（鍵をよそへ送らせないため）。
export function target() {
  const t = { ...DEFAULT };
  const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
  if (m) { t.owner = m[1]; t.repo = location.pathname.split('/').filter(Boolean)[0] || t.repo; }
  if (isLocal()) {
    try { Object.assign(t, JSON.parse(localStorage.getItem('rim.gh') || '{}')); } catch (e) { /* 書きまちがいは無視 */ }
  }
  return t;
}

export function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
export function setToken(v) { try { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* 覚えられないブラウザ */ } }
export const hasToken = () => !!getToken();

export class SaveError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}
const MSG = {
  auth: '鍵がまちがっているか、期限が切れています。「設定」で鍵を登録し直してください。',
  perm: 'この鍵では書き込めません。鍵を作るときの「Repository access」と「Contents: Read and write」を確かめてください。',
  retry: '保存できませんでした。もう一度押してください。',
  none: '設定で鍵を登録すると保存できます。',
};

async function api(method, path, body, token = getToken()) {
  const t = target();
  let r;
  try {
    r = await fetch(`${t.api}/repos/${t.owner}/${t.repo}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (e) { throw new SaveError(MSG.retry, 'net'); }
  if (r.status === 401) throw new SaveError(MSG.auth, 'auth');
  if (r.status === 403 || r.status === 404) throw new SaveError(MSG.perm, 'perm');
  if (!r.ok) throw new SaveError(MSG.retry, r.status === 409 || r.status === 422 ? 'conflict' : 'http');
  return r.json();
}

// 鍵が使えるかを確かめる（読むだけ。書き込みは試さない）
export async function checkToken(token) {
  const t = target();
  await api('GET', `/git/ref/heads/${t.branch}`, null, token);
  return true;
}

// 1つのファイルの、いまの文字を読む（公開ページを通さず、GitHub のブランチから直接。鍵を使う）
// 公開ページは保存してから数分は古いことがあるので、「読んで・少し変えて・書き戻す」ときはこちらを使う。
// 読めなかったら SaveError（kind：auth＝鍵が切れている／それ以外＝読めなかった）。古い中身には逃げない。
export async function readText(path) {
  if (!hasToken()) throw new SaveError(MSG.none, 'none');
  const t = target();
  const p = String(path).split('/').map(encodeURIComponent).join('/');
  const r = await api('GET', `/contents/${p}?ref=${encodeURIComponent(t.branch)}`);
  if (!r || r.type !== 'file' || r.encoding !== 'base64' || typeof r.content !== 'string') throw new SaveError(MSG.retry, 'read');
  try {
    const bin = atob(r.content.replace(/\s/g, ''));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch (e) { throw new SaveError(MSG.retry, 'read'); }
}

const toBase64 = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(',')[1] || '');
  fr.onerror = () => rej(new SaveError(MSG.retry, 'read'));
  fr.readAsDataURL(blob);
});

// files＝[{ path, text か blob。消すときは del:true }] を、1つのコミットにする。
// 戻り値：{ commit, files:[{ path, sha（消したものは null）}] }
// 同じ時刻にほかのpushがあって書き込めなかったら、最新を読み直して、もう一度だけ試す。
export async function commitFiles(files, message) {
  if (!hasToken()) throw new SaveError(MSG.none, 'none');
  const t = target();
  const tree = [];
  const out = [];
  for (const f of files) {
    if (f.del) { tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); out.push({ path: f.path, sha: null }); continue; }
    const blob = f.blob || new Blob([f.text], { type: 'text/plain' });
    const b = await api('POST', '/git/blobs', { content: await toBase64(blob), encoding: 'base64' });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    out.push({ path: f.path, sha: b.sha });
  }
  const once = async () => {
    const ref = await api('GET', `/git/ref/heads/${t.branch}`);
    const head = await api('GET', `/git/commits/${ref.object.sha}`);
    const tr = await api('POST', '/git/trees', { base_tree: head.tree.sha, tree });
    const c = await api('POST', '/git/commits', { message, tree: tr.sha, parents: [ref.object.sha] });
    await api('PATCH', `/git/refs/heads/${t.branch}`, { sha: c.sha, force: false });
    return c.sha;
  };
  let commit;
  try { commit = await once(); } catch (e) {
    if (e.kind === 'auth' || e.kind === 'perm') throw e;
    commit = await once(); // 最新を読み直して、もう一度だけ
  }
  return { commit, files: out };
}
