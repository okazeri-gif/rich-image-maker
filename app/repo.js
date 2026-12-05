// 案件の一覧。公開ページの一覧（assets/manifest.json）に、画面から保存したばかりのもの（手元の写し）を重ねる。
// 保存＝GitHubにコミット（app/github.js）→ 写しに入れる（app/local.js）→ 一覧に重ねる。保存した瞬間からその画面で使える。
// 公開ページの更新が終わって一覧に同じものが出たら、写しは自動で捨てて本物を使う（画面を使う人は気にしなくてよい）。

import { commitFiles } from './github.js';
import { pending, putSaved } from './local.js';

export const DEFAULT_PROJECT_COLORS = { main: '#2b4c9b', accent: '#d1a54f', text: '#1d2333', em: '#2b4c9b' };
export const KIND_PREFIX = { bg: 'bg_', person: 'person_', deco: 'deco_', logo: 'logo_' };
export const KIND_NAMES = { bg: '背景', person: '人物・キャラ', deco: '飾り', logo: 'ロゴ' };
export const kindFromName = (file) => {
  const low = String(file).toLowerCase();
  for (const [k, pre] of Object.entries(KIND_PREFIX)) if (low.startsWith(pre)) return k;
  return /\.svg$/.test(low) ? 'logo' : null;
};

export const R = { manifest: { projects: [] }, saved: [], projects: [] };

const blobUrls = new Map(); // 写しの中身（Blob）→ 画面で使うURL
export function urlOf(blob) {
  if (!blobUrls.has(blob)) blobUrls.set(blob, URL.createObjectURL(blob));
  return blobUrls.get(blob);
}
const enc = (s) => String(s).split('/').map(encodeURIComponent).join('/');
export const fileUrl = (pid, file) => `assets/${encodeURIComponent(pid)}/${enc(file)}`;

function merge() {
  const projects = JSON.parse(JSON.stringify(R.manifest.projects || []));
  const get = (pid) => {
    let p = projects.find((x) => x.id === pid);
    if (!p) { p = { id: pid, name: pid, colors: { ...DEFAULT_PROJECT_COLORS }, assets: [], presets: [], fresh: true }; projects.push(p); }
    return p;
  };
  const fontBlobs = new Map();
  for (const e of R.saved) {
    const m = /^assets\/([^/]+)\/(.+)$/.exec(e.path);
    if (!m) continue;
    const [, pid, rest] = m;
    const p = get(pid);
    if (rest === 'project.json') {
      if (e.del) continue;
      let meta = {};
      try { meta = JSON.parse(e.text); } catch (err) { continue; }
      p.name = meta.name || pid;
      p.tone = meta.tone && typeof meta.tone === 'object' ? meta.tone : undefined;
      p.colors = { ...DEFAULT_PROJECT_COLORS, ...(meta.colors || {}), ...((p.tone && p.tone.colors) || {}) };
      p.kit = meta.kit && typeof meta.kit === 'object' ? meta.kit : undefined;
      p.rev = e.sha;
    } else if (rest.startsWith('presets/') && rest.endsWith('.json')) {
      const id = rest.slice(8, -5);
      p.presets = (p.presets || []).filter((x) => x.id !== id);
      if (e.del) continue;
      let data = null;
      try { data = JSON.parse(e.text); } catch (err) { continue; }
      p.presets.push({ id, template: data.template, title: data.title, sha: e.sha, data });
      p.presets.sort((a, b) => (a.id < b.id ? -1 : 1));
    } else if (rest.startsWith('fonts/')) {
      if (!e.del && e.blob) fontBlobs.set(e.path, e.blob);
    } else if (!rest.includes('/')) {
      p.assets = (p.assets || []).filter((a) => a.file !== rest);
      if (e.del) continue;
      p.assets.push({ file: rest, kind: kindFromName(rest) || 'bg', sha: e.sha, blob: e.blob });
    }
  }
  const order = { bg: 0, person: 1, deco: 2, logo: 3 };
  for (const p of projects) {
    p.assets = (p.assets || []).sort((a, b) => (order[a.kind] - order[b.kind]) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    p.presets = p.presets || [];
    // 書体のファイルの場所（写しがあれば写し）
    for (const f of (p.kit && p.kit.fonts) || []) {
      const b = fontBlobs.get(`assets/${p.id}/${f.file}`);
      f.url = b ? urlOf(b) : fileUrl(p.id, f.file);
    }
  }
  R.projects = projects;
}

export async function loadRepo() {
  const r = await fetch('assets/manifest.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('assets/manifest.json が読めません');
  R.manifest = await r.json();
  R.saved = await pending(R.manifest);
  merge();
  return R.projects;
}
export const project = (id) => R.projects.find((p) => p.id === id) || null;

// files＝[{ path, text か blob。消すときは del:true }]。1回の保存＝1つのコミット
export async function save(files, message) {
  const res = await commitFiles(files, message);
  const ts = Date.now();
  const entries = res.files.map((f, i) => {
    const src = files[i];
    return { path: f.path, sha: f.sha, ts, ...(src.del ? { del: true } : src.blob ? { blob: src.blob } : { text: src.text }) };
  });
  await putSaved(entries);
  const paths = new Set(entries.map((e) => e.path));
  R.saved = R.saved.filter((e) => !paths.has(e.path)).concat(entries);
  merge();
  return res;
}

// 素材の場所（画面で使うもの）。写しがあれば写しの中身、無ければ公開ページのファイル
export function assetView(p, a) {
  const svg = /\.svg$/i.test(a.file);
  const src = a.blob || fileUrl(p.id, a.file);
  const thumb = a.thumb ? `assets/${encodeURIComponent(p.id)}/${enc(a.thumb)}` : svg ? (a.blob ? urlOf(a.blob) : src) : null;
  return { id: `repo:${p.id}/${a.file}`, name: a.file, kind: a.kind, src, thumb };
}

// 文言セットの中身
export async function presetData(p, id) {
  const hit = (p.presets || []).find((x) => x.id === id);
  if (hit && hit.data) return hit.data;
  const u = `assets/${encodeURIComponent(p.id)}/presets/${encodeURIComponent(id)}.json`;
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`文言セット ${u} が読めません`);
  try { return await r.json(); } catch (e) { throw new Error(`文言セット ${u} の書き方がまちがっています（${e.message}）`); }
}

// 文言セットのファイルの文字そのまま（名前を変えるとき、title 以外を1文字も変えないために使う）
export async function presetText(p, id) {
  const path = `assets/${p.id}/presets/${id}.json`;
  const e = R.saved.find((x) => x.path === path && !x.del && typeof x.text === 'string');
  if (e) return e.text;
  const u = `assets/${encodeURIComponent(p.id)}/presets/${encodeURIComponent(id)}.json`;
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`文言セット ${u} が読めません`);
  return r.text();
}

// その素材（ファイル名）を使っている文言セット
export async function presetsUsing(p, file) {
  const out = [];
  const has = (v) => (typeof v === 'string' ? v === file : Array.isArray(v) ? v.some(has) : v && typeof v === 'object' ? Object.values(v).some(has) : false);
  for (const s of p.presets || []) {
    try { const d = await presetData(p, s.id); if (has(d.values)) out.push(s); } catch (e) { /* 読めない文言セットは数えない */ }
  }
  return out;
}

// 画面から入れた素材の名前：種類_年月日_番号.拡張子（同じ名前があれば番号を進める）
export function assetName(kind, ext, taken, date = new Date()) {
  const d = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  for (let n = 1; ; n++) {
    const name = `${KIND_PREFIX[kind]}${d}_${n}.${ext}`;
    if (!taken.has(name.replace(/\.[^.]+$/, ''))) { taken.add(name.replace(/\.[^.]+$/, '')); return name; }
  }
}
