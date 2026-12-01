// 手元の写し。画面から保存したものを、公開ページの更新（数分）が終わるまでのあいだ、このブラウザの中にも持っておく。
// 正本はGitHubのリポジトリ。ここは「保存した直後から使える・再読み込みしても見える」ためのつなぎで、
// 公開ページの一覧（assets/manifest.json）に同じものが出たら、写しは捨てて本物を使う。
// 1件＝{ path, sha（GitHubが付けた中身の印）, ts, del?, text?（JSON）, blob?（画像・書体） }

const DB = 'rim', STORE = 'saved';
const KEEP_MS = 30 * 60 * 1000; // 30分たっても一覧に出ないときは、写しを捨てて公開ページのとおりにする

let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((res, rej) => {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'path' });
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  }
  return dbP;
}
const run = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
};

export async function allSaved() { try { return (await run('readonly', (s) => s.getAll())) || []; } catch (e) { return []; } }
export async function putSaved(entries) { try { await run('readwrite', (s) => { for (const e of entries) s.put(e); }); } catch (e) { /* 写しが持てなくても、保存そのものは済んでいる */ } }
export async function dropSaved(paths) { try { await run('readwrite', (s) => { for (const p of paths) s.delete(p); }); } catch (e) { /* 同上 */ } }

// 一覧（manifest）に載っている「場所 → 中身の印」
export function manifestShas(manifest) {
  const m = new Map();
  for (const p of (manifest && manifest.projects) || []) {
    const base = `assets/${p.id}/`;
    if (p.rev) m.set(`${base}project.json`, p.rev);
    for (const a of p.assets || []) m.set(base + a.file, a.sha || '');
    for (const s of p.presets || []) m.set(`${base}presets/${s.id}.json`, s.sha || '');
    for (const f of (p.kit && p.kit.fonts) || []) m.set(base + f.file, f.sha || '');
  }
  return m;
}

// 公開ページが追いついた写しを捨てて、まだ要る写しだけを返す
export async function pending(manifest, now = Date.now()) {
  const shas = manifestShas(manifest);
  const keep = [], drop = [];
  for (const e of await allSaved()) {
    const cur = shas.get(e.path);
    const caught = e.del ? cur === undefined : cur === e.sha;
    if (caught || now - e.ts > KEEP_MS) drop.push(e.path); else keep.push(e);
  }
  if (drop.length) await dropSaved(drop);
  return keep.sort((a, b) => a.ts - b.ts);
}
