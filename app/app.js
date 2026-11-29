// 画面（左の入力・右のプレビュー）。型の中身は知らない。template.json から入力欄を作る。

import { loadTemplate, ensureFonts, waitFonts, render, fit, tooSmall, BASE_CSS, isEmpty } from './engine.js';
import { resolveTone, toneCss, toneFonts, mergeFonts, isLight, COLOR_KEYS } from './tone.js';
import { toRuns, fromRuns, plain, TONE_COLORS } from './rich.js';
import { loadImage, loadThumb, remember } from './images.js';
import { exportPng, exportJpeg } from './export.js';

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

const S = {
  manifest: null, index: null, project: null,
  tone: null, colors: null, colorOver: {}, // tone＝案件のトンマナ（色の上書きこみ）。colors＝その色。colorOver＝この場かぎりの色の上書き
  tpl: null, size: null, fonts: {}, fontCss: '', css: '', store: {}, session: [], root: null, token: 0,
  preset: '', presetNotes: [],
};

const shadow = $('#stage').attachShadow({ mode: 'open' });
const styleEl = document.createElement('style');
shadow.append(styleEl);

// ---------- 値の出し入れ ----------
const cur = () => S.store[S.tpl.id];
function getVal(path) {
  const p = path.split('.');
  let v = cur().values;
  for (const k of p) v = v == null ? v : v[k];
  return v;
}
function setVal(path, val) {
  const p = path.split('.');
  let v = cur().values;
  for (const k of p.slice(0, -1)) v = v[k];
  v[p[p.length - 1]] = val;
}
function fieldAt(path) {
  const [a, , c] = path.split('.');
  const top = S.tpl.def.fields.find((f) => f.id === a);
  return c ? top.fields.find((f) => f.id === c) : top;
}
function sampleValues(fields) {
  const o = {};
  for (const f of fields) {
    if (f.type === 'image') o[f.id] = null;
    else if (f.type === 'repeat') o[f.id] = clone(f.sample || []).map((it) => ({ ...sampleValues(f.fields), ...it }));
    else o[f.id] = f.sample || '';
  }
  return o;
}
function newItem(f) {
  const o = {};
  for (const sf of f.fields) o[sf.id] = sf.type === 'image' ? null : (sf.sample || '');
  return o;
}

// ---------- 素材 ----------
const assetUrl = (pid, file) => `assets/${encodeURIComponent(pid)}/${encodeURIComponent(file)}`;
function assetsFor(kind) {
  const repo = (S.project.assets || [])
    .filter((a) => kind === 'any' || a.kind === kind)
    .map((a) => ({ id: `repo:${S.project.id}/${a.file}`, name: a.file, kind: a.kind, src: assetUrl(S.project.id, a.file),
      thumb: a.thumb ? `assets/${encodeURIComponent(S.project.id)}/${a.thumb.split('/').map(encodeURIComponent).join('/')}` : null }));
  const tmp = S.session.filter((a) => kind === 'any' || a.kind === kind);
  return [...repo, ...tmp];
}
async function chooseImage(path, asset) {
  const f = fieldAt(path);
  const e = await loadImage(asset.id, asset.src, f.kind || 'any');
  remember(e.url, e);
  setVal(path, { id: asset.id, url: e.url, name: asset.name });
}
async function applyDefaults() {
  const st = cur();
  if (st.project === S.project.id) return;
  st.project = S.project.id;
  const clear = (fields, vals) => {
    for (const f of fields) {
      if (f.type === 'image' && vals[f.id] && String(vals[f.id].id).startsWith('repo:')) vals[f.id] = null;
      if (f.type === 'repeat') (vals[f.id] || []).forEach((it) => clear(f.fields, it));
    }
  };
  clear(S.tpl.def.fields, st.values);
  for (const f of S.tpl.def.fields) {
    if (f.type === 'image' && f.default === 'first' && !st.values[f.id]) {
      const a = assetsFor(f.kind)[0];
      if (a) await chooseImage(f.id, a).catch((e) => console.warn(e));
    }
  }
}

// ---------- 描く ----------
function state() {
  return { size: S.size, tone: S.tone, values: cur().values, adjust: cur().adjust };
}
// 案件のトンマナ（＋色の上書き）を決めて、部品の見た目のCSSを作り直す
function setTone() {
  S.tone = resolveTone(S.project, S.colorOver);
  S.colors = S.tone.colors;
  applyCss();
  buildSwatches();
}
function applyCss() {
  if (!S.tone || !S.tpl) return;
  S.css = `${toneCss(S.tone)}\n${S.tpl.css}`;
  styleEl.textContent = `${BASE_CSS}\n${S.css}`;
}
// 型のフォント＋トンマナのフォントを読み込む
async function loadFonts(tpl = S.tpl) {
  const fonts = mergeFonts(tpl.def.fonts, toneFonts(S.tone));
  const css = await ensureFonts(fonts).catch(() => { say('フォントが読めません（ネット接続を確認）', true); return ''; });
  S.fonts = fonts; S.fontCss = css;
}
function showWarns(warns) {
  const small = S.root ? tooSmall(S.root, S.tpl, S.size) : new Set();
  for (const el of document.querySelectorAll('#form .fld[data-path]')) {
    el.classList.toggle('over', warns.has(el.dataset.path));
    el.classList.toggle('small', small.has(el.dataset.path) && !warns.has(el.dataset.path));
  }
}
function draw() {
  if (!S.tpl) return;
  const token = ++S.token;
  const root = render(S.tpl, state());
  if (S.root) S.root.replaceWith(root); else shadow.append(root);
  S.root = root;
  showWarns(fit(root, S.tpl, state()));
  showAreas();
  S.fontsReady = waitFonts(root, S.fonts).then(() => {
    if (token === S.token) { showWarns(fit(root, S.tpl, state())); showAreas(); }
  });
}

// ---------- タップの範囲（型の template.json に "areas": "セレクタ" があるとき） ----------
// 画像の上での、ボタンごとの左上の座標・幅・高さ（実寸のpx）。LINEのリッチメニューの設定にそのまま写せる。
function tapAreas() {
  const sel = S.tpl && S.tpl.def.areas;
  if (!sel || !S.root) return [];
  const R = S.root.getBoundingClientRect();
  const k = R.width / S.size.w || 1;
  return [...S.root.querySelectorAll(sel)].map((el) => {
    const r = el.getBoundingClientRect();
    const x = Math.round((r.left - R.left) / k), y = Math.round((r.top - R.top) / k);
    return { x, y, width: Math.round((r.right - R.left) / k) - x, height: Math.round((r.bottom - R.top) / k) - y };
  });
}
function showAreas() {
  const box = $('#areas');
  const list = tapAreas();
  box.hidden = !list.length;
  if (!list.length) return;
  $('#areasBody').replaceChildren(...list.map((a, i) => h('tr', {},
    h('th', {}, `ボタン${i + 1}`), h('td', {}, String(a.x)), h('td', {}, String(a.y)), h('td', {}, String(a.width)), h('td', {}, String(a.height)))));
}
function layout() {
  const area = $('#stageArea'), box = $('#stageBox'), stage = $('#stage');
  if (!S.size) return;
  const sc = Math.min((area.clientWidth - 44) / S.size.w, (area.clientHeight - 44) / S.size.h, 1);
  box.style.width = `${S.size.w * sc}px`;
  box.style.height = `${S.size.h * sc}px`;
  stage.style.width = `${S.size.w}px`;
  stage.style.height = `${S.size.h}px`;
  stage.style.transform = `scale(${sc})`;
  $('#sizeNote').textContent = `書き出しは実寸 ${S.size.w}×${S.size.h}（表示は${Math.round(sc * 100)}%）`;
}
new ResizeObserver(layout).observe($('#stageArea'));

// ---------- 入力欄 ----------
function textField(f, path) {
  const multi = f.type === 'multiline';
  const deco = Array.isArray(f.deco) && f.deco.length ? f.deco : null;
  let input;
  if (deco) {
    // 文字を飾れる欄：記号（** など）は見せず、飾った見た目で出す。飾りは上の「文字の飾り」のボタンで付ける
    input = h('div', { class: `ed ${multi ? 'multi' : ''}`, contenteditable: 'plaintext-only', spellcheck: 'false', role: 'textbox', 'aria-label': f.label, style: multi ? `min-height:${(f.rows || 2) * 1.5 + 1.1}em` : null });
    if (input.contentEditable !== 'plaintext-only') input.contentEditable = 'true';
    input._path = path; input._field = f;
    renderEditor(input, toRuns(getVal(path) || ''));
    const commit = () => { setVal(path, editorValue(input)); draw(); };
    input.addEventListener('input', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (multi) { insertText(input, '\n'); commit(); }
    });
    input.addEventListener('paste', (e) => {
      e.preventDefault();
      let t = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
      t = t.replace(/\r\n?/g, '\n');
      if (!multi) t = t.replace(/\n+/g, ' ');
      if (t) { insertText(input, t); commit(); }
    });
    input.addEventListener('drop', (e) => e.preventDefault());
    input.addEventListener('focus', () => decoFocus(input));
  } else {
    input = multi
      ? h('textarea', { rows: f.rows || 2, spellcheck: 'false' })
      : h('input', { type: 'text', spellcheck: 'false' });
    input.value = getVal(path) || '';
    input.addEventListener('input', () => { setVal(path, input.value); draw(); });
    input.addEventListener('focus', () => decoFocus(null));
  }
  return h('div', { class: `fld ${f.width || ''} ${deco ? 'deco' : ''}`, dataset: { path } },
    h('label', {}, f.label),
    input,
    h('div', { class: 'warn' }, '長すぎます（これ以上は小さくできません。文字を減らすか、改行してください）'),
    h('div', { class: 'warn small' }, 'スマホでは読めない小ささになります（文字を減らすか、改行してください）'));
}

// ---------- 文字の飾り（入力欄の中の見た目と、上のボタンの列） ----------
// 入力欄の中身は「同じ飾りが続くかたまり」ごとの span。値は記号つきの文字（app/rich.js）で持つ。
const D = { ed: null, sel: null };
const ED_SIZE = { s: '.8em', l: '1.22em', xl: '1.5em' };
const colorHex = (v) => (TONE_COLORS.includes(v) ? S.tone.colors[v] : v);
function renderEditor(ed, runs) {
  ed.textContent = '';
  let last = '';
  for (const r of runs) {
    last = r.text;
    if (!r.em && !r.b && !r.ul && !r.color && !r.size) { ed.append(r.text); continue; }
    const sp = document.createElement('span');
    sp.className = 'r';
    if (r.em) sp.dataset.em = '1';
    if (r.b) sp.dataset.b = '1';
    if (r.ul) sp.dataset.ul = '1';
    if (r.color) {
      sp.dataset.c = r.color;
      const hex = colorHex(r.color) || '#000000';
      sp.style.color = hex;
      if (isLight(hex)) sp.classList.add('lt'); // 白っぽい色は、入力欄の中では濃い下地に乗せて見えるようにする
    }
    if (r.size) { sp.dataset.s = r.size; sp.style.fontSize = ED_SIZE[r.size]; }
    sp.textContent = r.text;
    ed.append(sp);
  }
  // 最後が改行のとき、次の行が見えるように1つ足す（値には入らない）
  if (last.endsWith('\n')) ed.append(h('br', { 'data-pad': '' }));
}
function editorRuns(ed) {
  const runs = [];
  const walk = (node, at) => {
    const kids = [...node.childNodes];
    kids.forEach((n, i) => {
      if (n.nodeType === 3) { if (n.nodeValue) runs.push({ ...at, text: n.nodeValue }); return; }
      if (n.nodeType !== 1) return;
      if (n.tagName === 'BR') { if (!(node === ed && i === kids.length - 1) && !n.hasAttribute('data-pad')) runs.push({ text: '\n' }); return; }
      if (/^(DIV|P)$/.test(n.tagName) && runs.length) runs.push({ text: '\n' });
      let next = at;
      if (n.classList.contains('r')) {
        const d = n.dataset;
        next = {};
        if (d.em) next.em = true;
        if (d.b) next.b = true;
        if (d.ul) next.ul = true;
        if (d.c) next.color = d.c;
        if (d.s) next.size = d.s;
      }
      walk(n, next);
    });
  };
  walk(ed, {});
  return runs;
}
const editorValue = (ed) => fromRuns(editorRuns(ed));
// 選んでいる範囲（入力欄の先頭から何文字目〜何文字目）
function selOffsets(ed) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!ed.contains(r.startContainer) || !ed.contains(r.endContainer)) return null;
  const at = (node, off) => { const pre = document.createRange(); pre.selectNodeContents(ed); pre.setEnd(node, off); return pre.toString().length; };
  return [at(r.startContainer, r.startOffset), at(r.endContainer, r.endOffset)];
}
function setSel(ed, s, e) {
  const tw = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let seen = 0, okS = false, okE = false;
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const len = n.nodeValue.length;
    if (!okS && s <= seen + len) { range.setStart(n, s - seen); okS = true; }
    if (!okE && e <= seen + len) { range.setEnd(n, e - seen); okE = true; break; }
    seen += len;
  }
  if (!okS) { range.selectNodeContents(ed); range.collapse(false); } else if (!okE) range.setEnd(ed, ed.childNodes.length);
  const sel = window.getSelection();
  sel.removeAllRanges(); sel.addRange(range);
}
const toCells = (runs) => { const c = []; for (const r of runs) for (let i = 0; i < r.text.length; i++) c.push({ ...r, text: r.text[i] }); return c; };
function toRunsFromCells(cells) {
  const out = [];
  const same = (a, b) => ['em', 'b', 'ul', 'color', 'size'].every((k) => a[k] === b[k]);
  for (const c of cells) {
    const p = out[out.length - 1];
    if (p && same(p, c)) p.text += c.text; else out.push({ ...c });
  }
  return out;
}
// 選んでいる所に文字を入れる（改行・貼りつけ）。入れた文字は、すぐ前の文字と同じ飾りになる
function insertText(ed, text) {
  const cells = toCells(editorRuns(ed));
  const [a, b] = selOffsets(ed) || [cells.length, cells.length];
  const at = cells[a - 1] && cells[a - 1].text !== '\n' ? cells[a - 1] : {};
  const add = [...text].flatMap((ch) => toCells([{ ...at, text: ch }]));
  cells.splice(Math.min(a, b), Math.abs(b - a), ...add);
  renderEditor(ed, toRunsFromCells(cells));
  const pos = Math.min(a, b) + add.length;
  setSel(ed, pos, pos);
}
// 上のボタン：kind＝'em'・'b'・'ul'（付ける／外す）、'color'・'size'（val に変える。val が空なら外す）、'clear'（全部外す）
function decoApply(kind, val) {
  const ed = D.ed;
  if (!ed || !ed.isConnected) return decoSay('先に、飾りたい入力欄の文字を選んでください');
  const sel = selOffsets(ed) || D.sel;
  if (!sel || sel[0] === sel[1]) return decoSay('先に、飾りたい文字をなぞって選んでください');
  const [a, b] = [Math.min(...sel), Math.max(...sel)];
  const cells = toCells(editorRuns(ed));
  const hit = cells.slice(a, b).filter((c) => c.text !== '\n');
  const allOn = hit.length > 0 && hit.every((c) => c[kind]);
  for (const c of hit) {
    if (kind === 'clear') { for (const k of ['em', 'b', 'ul', 'color', 'size']) delete c[k]; }
    else if (kind === 'color' || kind === 'size') { if (val) c[kind] = val; else delete c[kind]; }
    else if (allOn) delete c[kind]; else c[kind] = true;
  }
  renderEditor(ed, toRunsFromCells(cells));
  ed.focus();
  setSel(ed, a, b);
  D.sel = [a, b];
  setVal(ed._path, editorValue(ed));
  decoSay('');
  draw();
}
function decoSay(msg) { $('#decoMsg').textContent = msg || ''; }
// どの欄にいるかで、押せるボタンを変える（型の template.json の "deco"）
function decoFocus(ed) {
  D.ed = ed; D.sel = null;
  const allow = ed ? ed._field.deco : [];
  for (const b of document.querySelectorAll('#decoBar [data-k]')) b.disabled = !ed || (b.dataset.k !== 'clear' && !allow.includes(b.dataset.k));
  $('#decoBar').classList.toggle('on', !!ed);
  $('#decoNow').textContent = ed ? `「${ed._field.label.replace(/（.*/, '')}」の文字を選んで押す` : '飾れる欄（うすい色の枠）の文字を選ぶと、押せるようになります';
  decoSay('');
}
document.addEventListener('selectionchange', () => { if (D.ed && D.ed.isConnected) { const s = selOffsets(D.ed); if (s) D.sel = s; } });
// 文字の色のボタン：案件のトンマナの色が並ぶ
function buildSwatches() {
  const box = $('#decoColors');
  if (!box) return;
  const seen = new Set();
  const list = [];
  for (const [k, lab] of COLOR_KEYS) { const hex = S.tone.colors[k]; if (!seen.has(hex)) { seen.add(hex); list.push([k, lab, hex]); } }
  if (!seen.has('#ffffff')) list.push(['#ffffff', '白', '#ffffff']);
  box.replaceChildren(...list.map(([k, lab, hex]) => h('button', { type: 'button', class: 'sw', title: lab, dataset: { k: 'color', v: k }, style: `background:${hex}` })));
  $('#form').style.setProperty('--ed-em', isLight(S.tone.colors.em) ? S.tone.colors.band : S.tone.colors.em);
  decoFocus(D.ed && D.ed.isConnected ? D.ed : null);
}
{
  const bar = $('#decoBar');
  // ボタンを押しても、入力欄で選んでいる範囲が外れないようにする
  bar.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b || b.disabled) return;
    decoApply(b.dataset.k, b.dataset.v || '');
  });
  $('#decoOther').addEventListener('input', (e) => decoApply('color', e.target.value));
}

function picker(f, path) {
  const box = h('div', { class: 'picker' });
  const kind = f.kind || 'any';
  const fill = () => {
    box.textContent = '';
    const val = getVal(path);
    const list = assetsFor(kind);
    if (!f.required) {
      box.append(h('button', { type: 'button', class: `thumb none ${val ? '' : 'on'}`, onclick: () => { setVal(path, null); fill(); draw(); } }, 'なし'));
    }
    for (const a of list) {
      // サムネイルは、用意済みの小さな画像を使う。無ければその場で小さく作る（緑は抜いた見た目）
      const t = h('button', { type: 'button', class: `thumb ${a.kind} ${val && val.id === a.id ? 'on' : ''}`, title: a.name },
        a.tmp && h('span', { class: 'tmp' }, 'この場かぎり'));
      if (a.thumb) t.style.backgroundImage = `url("${a.thumb}")`;
      else {
        t.classList.add('wait');
        loadThumb(a.id, a.src, a.kind).then((u) => { t.style.backgroundImage = `url("${u}")`; }).catch(() => {}).finally(() => t.classList.remove('wait'));
      }
      t.addEventListener('click', async () => {
        t.classList.add('busy');
        try { await chooseImage(path, a); } catch (e) { say(e.message, true); }
        fill(); draw();
      });
      box.append(t);
    }
    const file = h('input', { type: 'file', accept: 'image/*' });
    file.addEventListener('change', () => file.files[0] && addTemp(file.files[0]));
    box.append(h('label', { class: 'thumb add', title: '画像をここにドラッグ、またはクリックして選ぶ（保存はされません）' }, h('b', {}, '＋'), 'ドラッグで', '試す', file));
    if (!list.length) {
      box.append(h('div', { class: 'picker-empty' }, `この案件に${f.label.replace(/（.*/, '')}の素材がまだありません。assets/${S.project.id}/ に画像を入れると出ます。`));
    }
  };
  const addTemp = async (fileObj) => {
    if (!fileObj.type.startsWith('image/')) return;
    const a = { id: `tmp:${Date.now()}:${fileObj.name}`, name: fileObj.name, kind, src: fileObj, thumb: null, tmp: true };
    S.session.push(a);
    try { await chooseImage(path, a); } catch (e) { say('この画像は読めませんでした', true); S.session.pop(); }
    buildForm(); draw();
  };
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
  box.addEventListener('dragleave', () => box.classList.remove('drag'));
  box.addEventListener('drop', (e) => {
    e.preventDefault(); box.classList.remove('drag');
    const fl = e.dataTransfer.files && e.dataTransfer.files[0];
    if (fl) addTemp(fl);
  });
  fill();
  return h('div', { class: 'fld', dataset: { path } }, h('div', { class: 'lb' }, f.label), box);
}

function repeatField(f) {
  // counts＝並べられる個数が決まっている（例：リッチメニューは 2・3・4・6個）
  const okN = (n) => n >= f.min && n <= f.max && (!f.counts || f.counts.includes(n));
  const nextN = (n) => { for (let k = n + 1; k <= f.max; k++) if (okN(k)) return k; return 0; };
  const wrap = h('div', { class: 'fld' }, h('div', { class: 'lb' }, f.counts ? `${f.label}（${f.counts.join('・')}個）` : `${f.label}（${f.min}〜${f.max}個）`));
  const items = getVal(f.id);
  const setN = (n) => { while (items.length > n) items.pop(); while (items.length < n) items.push(newItem(f)); buildForm(); draw(); };
  if (f.counts) {
    wrap.append(h('div', { class: 'counts' }, h('span', {}, '個数'), ...f.counts.map((n) => h('button', { type: 'button', class: n === items.length ? 'on' : '', dataset: { n }, onclick: () => setN(n) }, `${n}個`))));
  }
  items.forEach((_, i) => {
    const del = h('button', { type: 'button', disabled: !okN(items.length - 1), onclick: () => { items.splice(i, 1); buildForm(); draw(); } }, '削除');
    const up = h('button', { type: 'button', disabled: i === 0, title: '上へ', onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; buildForm(); draw(); } }, '↑');
    const body = h('div', { class: 'rep-item' }, h('div', { class: 'rep-head' }, `${f.itemLabel || f.label} ${i + 1}`, h('span', {}, up, del)));
    body.append(...fieldRows(f.fields, `${f.id}.${i}.`));
    wrap.append(body);
  });
  const nx = nextN(items.length);
  wrap.append(h('button', { type: 'button', class: 'rep-add', disabled: !nx, onclick: () => setN(nx) },
    nx - items.length > 1 ? `＋ ${f.itemLabel || f.label}を${nx - items.length}個足す（${nx}個に）` : `＋ ${f.itemLabel || f.label}を足す`));
  return wrap;
}

// 幅が s / m の項目は、となり同士を横に並べる
function fieldRows(fields, prefix) {
  const out = [];
  let row = null;
  for (const f of fields) {
    const el = f.type === 'image' ? picker(f, prefix + f.id) : f.type === 'repeat' ? repeatField(f) : textField(f, prefix + f.id);
    if (f.width && f.type !== 'image' && f.type !== 'repeat') {
      if (!row) { row = h('div', { class: 'inline' }); out.push(row); }
      row.append(el);
    } else { row = null; out.push(el); }
  }
  return out;
}

function adjustGroup() {
  const g = h('div', { class: 'group' }, h('h3', {}, '微調整'));
  const adj = cur().adjust;
  let any = false;
  for (const f of S.tpl.def.fields) {
    if (f.type === 'image' && f.adjust) {
      any = true;
      const a = adj[f.id] || (adj[f.id] = { x: 0, y: 0, s: 1 });
      const name = f.label.replace(/（.*/, '');
      const rows = [['x', '位置（左右）', -400, 400, 1, (v) => v], ['y', '位置（上下）', -400, 400, 1, (v) => v], ['s', '大きさ', 0.4, 1.8, 0.01, (v) => `${Math.round(v * 100)}%`]];
      const grid = h('div', { class: 'adj' });
      const outs = {};
      for (const [k, lab, mn, mx, stp, fmt] of rows) {
        const o = h('output', {}, String(fmt(a[k])));
        const r = h('input', { type: 'range', min: mn, max: mx, step: stp });
        r.value = a[k];
        r.addEventListener('input', () => { a[k] = Number(r.value); o.textContent = fmt(a[k]); draw(); });
        outs[k] = [r, o, fmt];
        grid.append(h('span', {}, lab), r, o);
      }
      g.append(h('div', { class: 'adj-title' }, `${name}の位置と大きさ`, h('button', { type: 'button', onclick: () => { Object.assign(a, { x: 0, y: 0, s: 1 }); for (const k in outs) { outs[k][0].value = a[k]; outs[k][1].textContent = outs[k][2](a[k]); } draw(); } }, '元に戻す')), grid);
    }
    if (f.sizeAdjust) {
      any = true;
      const a = adj[f.id] || (adj[f.id] = { scale: 1 });
      const o = h('output', {}, `${Math.round(a.scale * 100)}%`);
      const bump = (d) => { a.scale = Math.min(1.3, Math.max(0.6, Math.round((a.scale + d) * 100) / 100)); o.textContent = `${Math.round(a.scale * 100)}%`; draw(); };
      g.append(h('div', { class: 'stepper' }, h('span', { class: 'lbl' }, `${f.label.replace(/（.*/, '')}の文字の大きさ`),
        h('button', { type: 'button', onclick: () => bump(-0.05) }, '−'), o, h('button', { type: 'button', onclick: () => bump(0.05) }, '＋')));
    }
  }
  return any ? g : null;
}

function buildForm() {
  const form = $('#form');
  const keep = $('#panel').scrollTop;
  form.textContent = '';
  decoFocus(null);
  const imgs = S.tpl.def.fields.filter((f) => f.type === 'image');
  const texts = S.tpl.def.fields.filter((f) => f.type !== 'image');
  if (imgs.length) form.append(h('div', { class: 'group' }, h('h3', {}, '素材'), fieldRows(imgs, '')));
  form.append(h('div', { class: 'group' }, h('h3', {}, '文言'), fieldRows(texts, '')));
  const adj = adjustGroup();
  if (adj) form.append(adj);
  $('#panel').scrollTop = keep;
}

// ---------- 案件・色 ----------
function buildColors() {
  const box = $('#colorInputs');
  box.textContent = '';
  for (const [k, lab] of COLOR_KEYS) {
    const code = h('code', {}, S.colors[k]);
    const inp = h('input', { type: 'color' });
    inp.value = S.colors[k];
    inp.addEventListener('input', () => { S.colorOver[k] = inp.value; setTone(); code.textContent = inp.value; showColors(); draw(); });
    box.append(h('label', {}, inp, h('span', {}, lab, h('br'), code)));
  }
  showColors();
}
// 案件の設定ファイル（project.json）に貼る形。色を変えていれば、変えた色が入る
function projectJson() {
  const base = S.project.tone && typeof S.project.tone === 'object' ? S.project.tone : null;
  const colors = { ...(base ? base.colors : S.project.colors), ...S.colorOver };
  return base ? { name: S.project.name, tone: { ...base, colors } } : { name: S.project.name, colors };
}
function showColors() {
  $('#colorDots').replaceChildren(...COLOR_KEYS.slice(0, 4).map(([k]) => h('i', { style: `background:${S.colors[k]}` })));
  $('#colorJson').value = JSON.stringify(projectJson(), null, 2);
  $('#pjPath').textContent = `assets/${S.project.id}/project.json`;
}
async function selectProject(id) {
  S.project = S.manifest.projects.find((p) => p.id === id) || S.manifest.projects[0];
  $('#project').value = S.project.id;
  S.colorOver = {};
  setTone();
  buildColors();
  S.preset = '';
  buildPresets();
  if (S.tpl) { await loadFonts(); await applyDefaults(); buildForm(); draw(); }
}

// ---------- 文言セット（assets/案件のid/presets/名前.json） ----------
// 書き方は docs/文言セットの作り方.md
const presetUrl = (pid, id) => `assets/${encodeURIComponent(pid)}/presets/${encodeURIComponent(id)}.json`;
function buildPresets() {
  const sel = $('#preset');
  const list = S.project.presets || [];
  const tname = (id) => (S.index.find((t) => t.id === id) || {}).name || id;
  sel.replaceChildren(
    h('option', { value: '' }, list.length ? '選ぶと、下の入力欄に流し込みます' : 'この案件に保存した文言はまだありません'),
    ...list.map((p) => h('option', { value: p.id }, `${p.title || p.id}（${tname(p.template)}）`)));
  // 一覧（manifest）にまだ無い文言セットをURLで開いたときも、選ばれている名前を出す
  if (S.preset && !list.some((p) => p.id === S.preset)) sel.append(h('option', { value: S.preset }, S.preset));
  sel.value = S.preset;
  sel.disabled = !list.length && !S.preset;
}
// 今の入力を、文言セットの形にする
function presetData() {
  const notes = [];
  const img = (v, path) => {
    if (!v) return null;
    if (String(v.id).startsWith('repo:')) return v.name;
    notes.push(path); // この場かぎりの画像は、ファイルが無いので書き出せない
    return null;
  };
  const vals = (fields, src, prefix) => {
    const o = {};
    for (const f of fields) {
      const v = src[f.id];
      if (f.type === 'image') o[f.id] = img(v, prefix + f.id);
      else if (f.type === 'repeat') o[f.id] = (v || []).map((it, i) => vals(f.fields, it, `${prefix}${f.id}.${i}.`));
      else o[f.id] = v == null ? '' : String(v);
    }
    return o;
  };
  const out = { template: S.tpl.id, size: S.size.id, values: vals(S.tpl.def.fields, cur().values, '') };
  const adjust = {};
  for (const f of S.tpl.def.fields) {
    const a = cur().adjust[f.id];
    if (!a) continue;
    if (f.type === 'image' && f.adjust && (a.x || a.y || (a.s || 1) !== 1)) adjust[f.id] = { x: a.x || 0, y: a.y || 0, s: a.s || 1 };
    if (f.sizeAdjust && a.scale && a.scale !== 1) adjust[f.id] = { scale: a.scale };
  }
  if (Object.keys(adjust).length) out.adjust = adjust;
  if (Object.keys(S.colorOver).length) out.colors = { ...S.colorOver };
  return { data: out, skipped: notes };
}
// 文言セットを入力欄に流し込む。省いた項目は空（見本の文言は入れない）
async function applyPreset(p, id) {
  if (!p || typeof p !== 'object') throw new Error('文言セットの中身が読めません');
  if (!S.index.some((t) => t.id === p.template)) throw new Error(`文言セットの型「${p.template}」がありません`);
  const tpl = await loadTemplate(p.template);
  const notes = [];
  const images = [];
  const fill = (fields, src, prefix) => {
    const o = {};
    const given = src && typeof src === 'object' ? src : {};
    for (const k of Object.keys(given)) if (!fields.some((f) => f.id === k)) notes.push(`この型に無い項目：${prefix}${k}`);
    for (const f of fields) {
      const v = given[f.id];
      if (f.type === 'image') {
        o[f.id] = null;
        if (typeof v === 'string' && v.trim()) images.push([prefix + f.id, v.trim()]);
        else if (f.required) images.push([prefix + f.id, null]);
      } else if (f.type === 'repeat') {
        let rows = Array.isArray(v) ? v : [];
        if (rows.length > f.max) { notes.push(`${f.label}は${f.max}個まで（${rows.length - f.max}個を外しました）`); rows = rows.slice(0, f.max); }
        o[f.id] = rows.map((it, i) => fill(f.fields, it, `${prefix}${f.id}.${i}.`));
        while (o[f.id].length < f.min) o[f.id].push(fill(f.fields, {}, `${prefix}${f.id}.${o[f.id].length}.`));
        if (f.counts && !f.counts.includes(o[f.id].length)) {
          // 並べられない個数（例：リッチメニューの5個）は、次に並べられる個数まで空の行で埋める
          const n = f.counts.find((c) => c > o[f.id].length) || f.counts[f.counts.length - 1];
          notes.push(`${f.label}は${f.counts.join('・')}個のどれか（${o[f.id].length}個→${n}個にしました）`);
          o[f.id].length = Math.min(o[f.id].length, n);
          while (o[f.id].length < n) o[f.id].push(fill(f.fields, {}, `${prefix}${f.id}.${o[f.id].length}.`));
        }
      } else o[f.id] = v == null ? '' : String(v);
    }
    return o;
  };
  const values = fill(tpl.def.fields, p.values, '');
  const adjust = {};
  for (const f of tpl.def.fields) {
    const a = (p.adjust || {})[f.id];
    if (!a || typeof a !== 'object') continue;
    if (f.type === 'image' && f.adjust) adjust[f.id] = { x: Number(a.x) || 0, y: Number(a.y) || 0, s: Number(a.s) || 1 };
    if (f.sizeAdjust) adjust[f.id] = { scale: Math.min(1.3, Math.max(0.6, Number(a.scale) || 1)) };
  }
  S.store[tpl.id] = { values, adjust, project: S.project.id };
  S.colorOver = {};
  for (const [k] of COLOR_KEYS) if (p.colors && /^#[0-9a-f]{6}$/i.test(p.colors[k] || '')) S.colorOver[k] = p.colors[k];
  setTone();
  buildColors();
  if (p.size && !tpl.def.sizes.some((z) => z.id === p.size)) notes.push(`この型に無いサイズ：${p.size}`);
  await selectTemplate(tpl.id, p.size);
  for (const [path, file] of images) {
    const f = fieldAt(path);
    const all = assetsFor('any');
    const a = file ? all.find((x) => x.name === file) : assetsFor(f.kind || 'any')[0];
    if (!a) { if (file) notes.push(`素材が見つかりません：${file}`); continue; }
    await chooseImage(path, a).catch(() => notes.push(`素材が読めません：${file}`));
  }
  S.preset = id || '';
  S.presetNotes = notes;
  buildPresets(); buildForm(); draw();
  say(notes.length ? `文言セットを入れました（注意：${notes.join('／')}）` : (id ? `文言セット「${id}」を入れました` : ''), notes.length > 0);
}
async function loadPreset(id) {
  const u = presetUrl(S.project.id, id);
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`文言セット ${u} が読めません`);
  let p;
  try { p = await r.json(); } catch (e) { throw new Error(`文言セット ${u} の書き方がまちがっています（${e.message}）`); }
  await applyPreset(p, id);
}
function setQuery(preset) {
  const q = new URLSearchParams();
  q.set('project', S.project.id);
  if (preset) q.set('preset', preset);
  history.replaceState(null, '', `${location.pathname}?${q}`);
}
$('#preset').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (!id) return;
  try { await loadPreset(id); setQuery(id); } catch (err) { console.error(err); say(err.message, true); buildPresets(); }
});
$('#exportPreset').addEventListener('click', async () => {
  const { data, skipped } = presetData();
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const ta = $('#presetJson');
  ta.value = text;
  $('#presetOut').hidden = false;
  try { await navigator.clipboard.writeText(text); } catch (e) { ta.select(); document.execCommand('copy'); }
  const btn = $('#exportPreset');
  btn.textContent = 'コピーしました';
  setTimeout(() => { btn.textContent = 'この内容を文言セットとして書き出す'; }, 1800);
  $('#presetPath').textContent = `assets/${S.project.id}/presets/名前.json`;
  $('#presetSkip').textContent = skipped.length ? '「ドラッグで試す」で入れた画像は書き出せないので、「なし」になっています。' : '';
});

// ---------- 型・サイズ ----------
function buildTemplateCards() {
  $('#templates').replaceChildren(...S.index.map((t) => h('button', {
    type: 'button', class: `tpl-card ${S.tpl && S.tpl.id === t.id ? 'on' : ''}`, onclick: () => { say(''); selectTemplate(t.id); },
  }, h('div', { class: 'th', style: `background-image:url("${t.thumb}")` }), h('span', {}, t.name))));
}
function buildSizes() {
  $('#sizes').replaceChildren(...S.tpl.def.sizes.map((s) => h('button', {
    type: 'button', class: s.id === S.size.id ? 'on' : '', onclick: () => { S.size = s; buildSizes(); layout(); draw(); },
  }, s.label || `${s.w}×${s.h}`)));
}
async function selectTemplate(id, sizeId) {
  const tpl = await loadTemplate(id);
  await loadFonts(tpl);
  S.tpl = tpl;
  if (!S.store[id]) S.store[id] = { values: sampleValues(tpl.def.fields), adjust: {}, project: null };
  S.size = tpl.def.sizes.find((z) => z.id === sizeId) || tpl.def.sizes[0];
  applyCss();
  await applyDefaults();
  buildTemplateCards(); buildSizes(); buildForm(); layout(); draw();
}

// ---------- 書き出し ----------
function say(msg, err) {
  const el = $('#status');
  el.textContent = msg || '';
  el.classList.toggle('err', !!err);
}
const pad = (n) => String(n).padStart(2, '0');
function fileName(ext = 'png') {
  const d = new Date();
  const clean = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '');
  return `${clean(S.project.name)}_${clean(S.tpl.def.name)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.${ext}`;
}
async function makePng() {
  await S.fontsReady;
  fit(S.root, S.tpl, state());
  return exportPng(S.root, S.css, S.size, S.fontCss);
}
// JPEG。型に重さの上限（template.json の "maxBytes"）があれば、収まるまで画質を自動で下げる
async function makeJpeg() {
  await S.fontsReady;
  fit(S.root, S.tpl, state());
  return exportJpeg(S.root, S.css, S.size, S.fontCss, { maxBytes: S.tpl.def.maxBytes || 0 });
}
const kb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}MB` : `${Math.round(n / 1000)}KB`);
async function download(format) {
  const btns = [$('#download'), $('#downloadJpg')];
  btns.forEach((b) => { b.disabled = true; });
  say('書き出し中…');
  try {
    const max = S.tpl.def.maxBytes || 0;
    const lim = S.tpl.def.maxBytesLabel || `上限${kb(max)}`;
    let blob, note = '', over = false;
    if (format === 'jpg') {
      const r = await makeJpeg();
      blob = r.blob;
      note = `${kb(blob.size)}・画質${r.quality}`;
      if (max) { over = !r.fits; note += over ? `。${lim}を超えています（画像や飾りを減らしてください）` : `。${lim}に収まりました`; }
    } else {
      blob = await makePng();
      note = kb(blob.size);
      if (max) { over = blob.size > max; note += over ? `。${lim}を超えています → JPEGを使ってください` : `。${lim}に収まりました`; }
    }
    const a = h('a', { href: URL.createObjectURL(blob), download: fileName(format) });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    S.lastExport = { format, bytes: blob.size, over };
    say(`保存しました：${a.download}（${note}）`, over);
  } catch (e) {
    console.error(e); say(`書き出せませんでした：${e.message}`, true);
  } finally { btns.forEach((b) => { b.disabled = false; }); }
}
$('#download').addEventListener('click', () => download('png'));
$('#downloadJpg').addEventListener('click', () => download('jpg'));
$('#copyAreas').addEventListener('click', async () => {
  const text = ['ボタン\t左上X\t左上Y\t幅\t高さ', ...tapAreas().map((a, i) => `${i + 1}\t${a.x}\t${a.y}\t${a.width}\t${a.height}`)].join('\n');
  try { await navigator.clipboard.writeText(text); } catch (e) { /* コピーできなくても表は見える */ }
  $('#copyAreas').textContent = 'コピーしました';
  setTimeout(() => { $('#copyAreas').textContent = '表をコピー'; }, 1500);
});
$('#copyColors').addEventListener('click', async () => {
  const ta = $('#colorJson');
  try { await navigator.clipboard.writeText(ta.value); } catch (e) { ta.select(); document.execCommand('copy'); }
  $('#copyColors').textContent = 'コピーしました';
  setTimeout(() => { $('#copyColors').textContent = 'コピー'; }, 1500);
});
$('#resetColors').addEventListener('click', () => { S.colorOver = {}; setTone(); buildColors(); draw(); });
$('#project').addEventListener('change', async (e) => {
  await selectProject(e.target.value);
  try { localStorage.setItem('rim.project', S.project.id); } catch (err) { /* 保存できなくても困らない */ }
  if (new URLSearchParams(location.search).has('preset')) setQuery('');
});
// ページのどこに落としても、画像がブラウザで開いてしまわないようにする
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());

// ---------- はじまり ----------
async function init() {
  const j = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${u} が読めません`); return r.json(); });
  [S.manifest, S.index] = await Promise.all([j('assets/manifest.json'), j('templates/index.json')]);
  if (!S.manifest.projects.length) throw new Error('案件がありません。assets/ に案件のフォルダを作ってください。');
  $('#project').replaceChildren(...S.manifest.projects.map((p) => h('option', { value: p.id }, p.name)));
  // ?project=案件のid&preset=文言セットの名前 で、文言が入った状態で開く（?p= ?t= は短い書き方）
  const q = new URLSearchParams(location.search);
  let last = null; // 前に選んだ案件を覚えておく（この端末だけ）
  try { last = localStorage.getItem('rim.project'); } catch (e) { /* 読めなくても困らない */ }
  await selectProject(q.get('project') || q.get('p') || last || S.manifest.projects[0].id);
  const tid = q.get('template') || q.get('t');
  const preset = q.get('preset');
  if (preset) {
    try { await loadPreset(preset); return; } catch (e) { console.error(e); S.presetError = e.message; }
  }
  await selectTemplate(S.index.some((t) => t.id === tid) ? tid : S.index[0].id);
  if (S.presetError) say(S.presetError, true);
}

// 確認用（scripts/check.mjs から使う）
window.RIM = {
  S, draw, buildForm, selectProject, selectTemplate, makePng, makeJpeg, tapAreas, isEmpty, loadPreset, applyPreset, presetData,
  values: () => cur().values, adjust: () => cur().adjust,
  setColors: (c) => { Object.assign(S.colorOver, c); setTone(); buildColors(); draw(); },
  // 文字の飾りの確認用：入力欄の a〜b 文字目を選ぶ／今の欄の値（記号つき）／飾りを抜いた文字
  select: (path, a, b) => { const ed = document.querySelector(`#form .fld[data-path="${path}"] .ed`); ed.focus(); setSel(ed, a, b); D.sel = [a, b]; return ed.textContent.length; },
  deco: decoApply, plain,
  small: () => [...document.querySelectorAll('#form .fld.small')].map((e) => e.dataset.path),
  pick: async (path, file) => { const a = assetsFor('any').find((x) => x.name === file); await chooseImage(path, a); buildForm(); draw(); },
  warns: () => [...document.querySelectorAll('#form .fld.over')].map((e) => e.dataset.path),
};
window.RIM.ready = init().catch((e) => {
  console.error(e);
  $('.main').replaceChildren(h('div', { class: 'fatal' }, `読み込めませんでした：${e.message}`));
  throw e;
});
