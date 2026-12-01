// 「＋ 素材を入れる」の窓。ドラッグ・クリックで選ぶ・貼り付け（Ctrl/⌘＋V）で受けた画像に、1枚ずつ種類を付ける。
// 名前は自動（種類_年月日_番号）。大きすぎる画像は長い辺を2500pxに縮める。保存そのものは app/app.js がやる。

import { h, modal } from './ui.js';
import { loadThumb } from './images.js';
import { KIND_NAMES, kindFromName, assetName } from './repo.js';
import { hasToken } from './github.js';

export const MAX_SIDE = 2500;
export const MAX_BYTES = 20 * 1000 * 1000; // 1枚の上限（これより重いと、保存に時間がかかりすぎる）
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const isSvg = (f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name || '');
export const isImage = (f) => !!f && (String(f.type).startsWith('image/') || /\.(jpe?g|png|webp|svg)$/i.test(f.name || ''));

// 保存する形にする：{ blob, ext, w, h, shrunk }。読めない画像は例外
export async function prepareFile(file) {
  if (isSvg(file)) return { blob: file.type ? file : new Blob([file], { type: 'image/svg+xml' }), ext: 'svg', w: 0, h: 0, shrunk: false };
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('この画像は読めませんでした'); }
  const { width: w, height: h } = bmp;
  const sc = Math.min(1, MAX_SIDE / Math.max(w, h));
  const type = EXT[file.type] ? file.type : 'image/png';
  if (sc === 1 && EXT[file.type]) { bmp.close && bmp.close(); return { blob: file, ext: EXT[type], w, h, shrunk: false }; }
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
  const cx = cv.getContext('2d');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close && bmp.close();
  const blob = await new Promise((r) => cv.toBlob(r, type, 0.92));
  if (!blob) throw new Error('この画像は読めませんでした');
  return { blob, ext: EXT[type], w: cv.width, h: cv.height, shrunk: sc < 1 };
}

// ファイル名に種類の頭が無いとき、中身から推す（scripts/build_manifest.py と同じ考え方）
async function guessKind(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0, 64, 64);
    const { width: w, height: hh } = bmp;
    bmp.close && bmp.close();
    const d = cx.getImageData(0, 0, 64, 64).data;
    let clear = 0, green = 0, edge = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      if (d[i + 3] < 200) clear++;
      if (x < 2 || y < 2 || x > 61 || y > 61) { edge++; if (d[i + 1] > 90 && d[i + 1] > d[i] * 1.35 && d[i + 1] > d[i + 2] * 1.35) green++; }
    }
    if (green / edge > 0.3) return 'person';
    if (clear / 4096 > 0.05) return hh >= w * 1.1 && Math.max(w, hh) >= 500 ? 'person' : 'deco';
    return Math.max(w, hh) < 500 ? 'deco' : 'bg';
  } catch (e) { return 'bg'; }
}

let seq = 0;
// files＝File の並び。hint＝入れようとした欄の種類（'bg'・'person'・'deco'・'logo'・'any'）。taken＝もう使われている名前（拡張子なし）
// 戻り値：{ action:'save'|'try', items:[{ name, kind, blob, key }] }。やめたら null
export async function openIntake(files, { hint = 'any', taken = new Set(), projectName = '' } = {}) {
  const rows = [];
  for (const file of files) {
    const row = { key: `in:${Date.now()}:${seq++}`, orig: file.name || '貼り付けた画像', err: '' };
    try {
      Object.assign(row, await prepareFile(file));
      if (row.blob.size > MAX_BYTES) row.err = `重すぎて保存できません（${(row.blob.size / 1e6).toFixed(1)}MB。1枚の上限は${MAX_BYTES / 1e6}MB）。小さくしてから入れてください`;
      row.kind = kindFromName(file.name || '') || (row.ext === 'svg' ? 'logo' : hint !== 'any' ? hint : await guessKind(row.blob));
    } catch (e) { row.err = e.message; }
    rows.push(row);
  }
  const list = h('div', { class: 'in-list' });
  const note = h('p', { class: 'hint' });
  const saveBtn = h('button', { type: 'button', class: 'mini', id: 'inSave' }, '保存');
  const tryBtn = h('button', { type: 'button', class: 'mini ghost', id: 'inTry' }, '保存しないで試す');
  const body = h('div', {},
    h('p', { class: 'modal-msg' }, `1枚ずつ種類を選んでください。名前は自動で付きます。${projectName ? `保存すると、案件「${projectName}」の素材に入ります。` : ''}`),
    list, note,
    h('div', { class: 'modal-btns' }, saveBtn, tryBtn, h('button', { type: 'button', class: 'mini ghost', onclick: () => m.close(null) }, 'やめる')));
  const m = modal('素材を入れる', body, { wide: true, id: 'intake' });
  const good = () => rows.filter((r) => !r.err && !r.off);
  const names = () => { const t = new Set(taken); for (const r of good()) r.name = assetName(r.kind, r.ext, t); };
  const draw = () => {
    names();
    list.replaceChildren(...rows.filter((r) => !r.off).map((r) => {
      const th = h('div', { class: `in-thumb ${r.kind || ''}` });
      if (!r.err) loadThumb(`${r.key}`, r.blob, r.ext === 'svg' ? 'bg' : r.kind).then((u) => { th.style.backgroundImage = `url("${u}")`; }).catch(() => {});
      const sel = h('select', { class: 'select in-kind', 'aria-label': '種類' }, Object.entries(KIND_NAMES).map(([k, lab]) => h('option', { value: k }, lab)));
      sel.value = r.kind || 'bg';
      sel.addEventListener('change', () => { r.kind = sel.value; draw(); });
      return h('div', { class: `in-row ${r.err ? 'bad' : ''}` }, th,
        r.err ? h('div', { class: 'in-err' }, h('b', {}, r.orig), h('br'), r.err)
          : h('div', { class: 'in-meta' }, h('label', {}, '種類', sel), h('div', { class: 'in-name' }, r.name, r.shrunk ? h('span', {}, `（長い辺を${MAX_SIDE}pxに縮めました）`) : null)),
        h('button', { type: 'button', class: 'in-x', title: 'この画像は入れない', onclick: () => { r.off = true; draw(); } }, '×'));
    }));
    const n = good().length;
    const key = hasToken();
    saveBtn.disabled = !n || !key;
    tryBtn.disabled = !n;
    saveBtn.textContent = n > 1 ? `${n}枚を保存` : '保存';
    note.textContent = key ? '緑の背景の人物・飾りは、使うときに自動で抜きます（保存する画像は元のまま）。' : '設定で鍵を登録すると保存できます。今は「保存しないで試す」だけ使えます（再読み込みで消えます）。';
    note.classList.toggle('warnline', !key);
    if (!rows.some((r) => !r.off)) m.close(null);
  };
  const out = (action) => m.close({ action, items: good().map((r) => ({ name: r.name, kind: r.kind, blob: r.blob, key: r.key })) });
  saveBtn.addEventListener('click', () => out('save'));
  tryBtn.addEventListener('click', () => out('try'));
  draw();
  return m.done;
}
