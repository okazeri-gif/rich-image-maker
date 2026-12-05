// 画面（左の入力・右のプレビュー）。型の中身は知らない。template.json から入力欄を作る。

import { loadTemplate, ensureFonts, waitFonts, render, fit, tooSmall, BASE_CSS, isEmpty, choiceOf } from './engine.js';
import { resolveTone, toneCss, toneFonts, mergeFonts, isLight, COLOR_KEYS, DEFAULT_TONE } from './tone.js';
import { toRuns, fromRuns, plain, TONE_COLORS } from './rich.js';
import { loadImage, loadThumb, remember } from './images.js';
import { exportPng, exportJpeg } from './export.js';
import { $, h, clone, modal, ask, askText } from './ui.js';
import { R, loadRepo, project as repoProject, save as repoSave, assetView, presetData as repoPreset, presetText, presetsUsing, KIND_NAMES } from './repo.js';
import { hasToken, setToken, checkToken, target } from './github.js';
import { customCss, fontFormat, fontInfo } from './fonts.js';
import { openIntake, isImage } from './intake.js';
import { initKit } from './kit.js';
import { initGen } from './gen.js';
import { openTplHelp, openCharHelp } from './help.js';
import { hasKey as hasClaudeKey, setKey as setClaudeKey, checkKey as checkClaudeKey } from './claude.js';

const S = {
  index: null, project: null,
  draft: null, draftSaved: '', // draft＝ブランドキットの今の中身（{ name, tone, kit }）。draftSaved＝最後に保存した中身（未保存かどうかを比べる）
  tone: null, colors: null, colorOver: {}, // tone＝案件のトンマナ（色の上書きこみ）。colors＝その色。colorOver＝文言セットの colors での上書き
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
function assetsFor(kind) {
  const star = ((S.draft && S.draft.kit) || {}).logo;
  const repo = (S.project.assets || [])
    .filter((a) => kind === 'any' || a.kind === kind)
    .map((a) => assetView(S.project, a));
  repo.sort((a, b) => (b.name === star) - (a.name === star)); // いつも使うロゴを先頭に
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
// 案件のトンマナ（ブランドキットの今の中身＋文言セットの色の上書き）を決めて、部品の見た目のCSSを作り直す
function setTone() {
  S.tone = resolveTone({ colors: S.project.colors, tone: S.draft.tone }, S.colorOver);
  S.colors = S.tone.colors;
  applyCss();
  buildSwatches();
  drawThumbsSoon();
}
function applyCss() {
  if (!S.tone || !S.tpl) return;
  S.css = `${toneCss(S.tone)}\n${S.tpl.css}`;
  styleEl.textContent = `${BASE_CSS}\n${S.css}`;
}
// 型のフォント＋トンマナのフォントを読み込む。自分で入れた書体（案件の fonts/）も、ここでページに入れる
const customStyle = document.head.appendChild(Object.assign(document.createElement('style'), { id: 'riCustomFonts' }));
async function loadFonts(tpl = S.tpl) {
  const fonts = mergeFonts(tpl.def.fonts, toneFonts(S.tone));
  const mine = customCss(((S.draft.kit || {}).fonts || []).map((f) => ({ family: f.family, file: f.file, url: new URL(f.url, location.href).href })));
  customStyle.textContent = mine;
  const css = await ensureFonts(fonts).catch(() => { say('フォントが読めません（ネット接続を確認）', true); return ''; });
  S.fonts = fonts; S.fontCss = `${css}\n${mine}`;
}
// 選ぶ項目で、いっしょに使うと崩れやすい組み合わせ（選択肢の warnWith の素材が入っているとき）。止めはしない
function choiceWarns() {
  const out = new Set();
  const vals = cur().values;
  for (const f of S.tpl.def.fields) {
    if (f.type !== 'choice') continue;
    const o = (f.options || []).find((x) => x.value === choiceOf(f, vals[f.id]));
    if (o && o.warnWith && !isEmpty(vals[o.warnWith])) out.add(f.id);
  }
  return out;
}
function showWarns(warns) {
  warns = new Set([...warns, ...choiceWarns()]);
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
  // 自分で入れた書体（案件の fonts/）も、届くまで待つ（届く前に位置を決めると、書き出しの文字の位置がずれる）
  const mine = ((S.draft && S.draft.kit && S.draft.kit.fonts) || []).map((f) => document.fonts.load(`40px "${f.family}"`, root.textContent || 'あ').catch(() => {}));
  S.fontsReady = Promise.all([waitFonts(root, S.fonts), ...mine]).then(() => {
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
  if (!S.size || !area.clientWidth) return; // 「背景・キャラクター生成」の画面を出しているあいだは、右の画像は隠れている
  const sc = Math.min((area.clientWidth - 44) / S.size.w, (area.clientHeight - 44) / S.size.h, 1);
  box.style.width = `${S.size.w * sc}px`;
  box.style.height = `${S.size.h * sc}px`;
  stage.style.width = `${S.size.w}px`;
  stage.style.height = `${S.size.h}px`;
  stage.style.transform = `scale(${sc})`;
  $('#sizeNote').textContent = `書き出しは実寸 ${S.size.w}×${S.size.h}（表示は${Math.round(sc * 100)}%）`;
}
new ResizeObserver(layout).observe($('#stageArea'));

// ---------- 右の画像を押すと、左の入力欄へ飛ぶ ----------
// 押した所から親へたどって、最初の data-f（engine.js が差し込みのときに付ける、入力欄の道すじ）を使う。
// 写真・ロゴ（data-img）は、その素材を選ぶ欄へ。乗せたときの枠は #stageBox の上に別に重ねる（.ri-root の中は触らない＝書き出しは変わらない）。
const fldOf = (path) => document.querySelector(`#form .fld[data-path="${CSS.escape(path)}"]`);
function imgPath(el, id) {
  const item = el.closest('[data-i]');
  if (item && S.root.contains(item)) {
    const rep = S.tpl.def.fields.find((f) => f.type === 'repeat' && (f.fields || []).some((sf) => sf.id === id));
    if (rep) return `${rep.id}.${item.getAttribute('data-i')}.${id}`;
  }
  return id;
}
// img＝false なら文字の欄だけ、true なら写真・ロゴの欄だけを探す
function fieldOf(el, img) {
  for (let n = el; n && n !== S.root.parentNode; n = n.parentElement) {
    if (!img) {
      const p = (n.getAttribute('data-f') || '').split(' ').filter(Boolean).find((x) => fldOf(x));
      if (p) return { path: p, el: n };
    } else {
      const id = n.getAttribute('data-img');
      if (id != null && fldOf(imgPath(n, id))) return { path: imgPath(n, id), el: n };
    }
  }
  return null;
}
// 画面の座標の所にある、いちばん手前の「入力欄につながる要素」（上に重なった飾りは飛ばす）。
// 文字が先：人物の写真は透明な所まで四角く重なっているので、その下に見えている文字を押したら文字の欄へ。
function hitAt(x, y) {
  if (!S.root || !S.tpl) return null;
  const els = shadow.elementsFromPoint(x, y).filter((el) => S.root.contains(el));
  for (const img of [false, true]) {
    for (const el of els) {
      const hit = fieldOf(el, img);
      if (hit) return hit;
    }
  }
  return null;
}
function jumpTo(path) {
  const fld = fldOf(path);
  if (!fld) return false;
  fld.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const inp = fld.querySelector(':scope > .ed, :scope > input[type=text], :scope > textarea');
  if (inp) {
    inp.focus({ preventScroll: true });
    if (inp.classList.contains('ed')) { const n = inp.textContent.length; setSel(inp, n, n); } else { const n = inp.value.length; inp.setSelectionRange(n, n); }
  }
  fld.classList.remove('jump');
  void fld.offsetWidth; // 続けて押しても、もう一度光る
  fld.classList.add('jump');
  clearTimeout(fld._jump);
  fld._jump = setTimeout(() => fld.classList.remove('jump'), 1200);
  return true;
}
{
  const host = $('#stage');
  const hit = h('div', { class: 'hit', hidden: true });
  $('#stageBox').append(hit);
  // 指のカーソルは、シャドウの中にだけ効く別の style で出す（書き出しは S.css だけを使うので入らない）
  shadow.append(h('style', {}, ':host(.pick) .ri-root,:host(.pick) .ri-root *{cursor:pointer!important}'));
  let raf = 0, last = null;
  const show = (x, y) => {
    const t = hitAt(x, y);
    host.classList.toggle('pick', !!t);
    hit.hidden = !t;
    if (!t) return;
    const b = $('#stageBox').getBoundingClientRect(), r = t.el.getBoundingClientRect();
    Object.assign(hit.style, { left: `${r.left - b.left}px`, top: `${r.top - b.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  };
  host.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    last = [e.clientX, e.clientY];
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (last) show(...last); });
  });
  host.addEventListener('pointerleave', () => { last = null; hit.hidden = true; host.classList.remove('pick'); });
  host.addEventListener('click', (e) => {
    const t = hitAt(e.clientX, e.clientY);
    if (t) jumpTo(t.path);
  });
}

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

// 選ぶ項目（type: "choice"）。選択肢に warn があれば、その注意を欄の下に出せるようにしておく
function choiceField(f, path) {
  const sel = h('select', { class: 'select', 'aria-label': f.label }, ...(f.options || []).map((o) => h('option', { value: o.value }, o.label)));
  sel.value = choiceOf(f, getVal(path));
  sel.addEventListener('change', () => { setVal(path, sel.value); draw(); });
  sel.addEventListener('focus', () => decoFocus(null));
  const warn = (f.options || []).find((o) => o.warn);
  return h('div', { class: 'fld choice', dataset: { path } },
    h('label', {}, f.label),
    sel,
    warn ? h('div', { class: 'warn' }, warn.warn) : null);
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
        a.tmp && h('span', { class: 'tmp' }, '未保存'));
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
    const file = h('input', { type: 'file', accept: 'image/*', multiple: true });
    file.addEventListener('change', () => { if (file.files.length) intake([...file.files], kind, path); file.value = ''; });
    box.append(h('label', { class: 'thumb add', title: '画像をここにドラッグ、またはクリックして選ぶ。貼り付け（Ctrl/⌘＋V）でも入ります' }, h('b', {}, '＋'), '素材を', '入れる', file));
    if (!list.length) {
      box.append(h('div', { class: 'picker-empty' }, `この案件に${f.label.replace(/（.*/, '')}の素材がまだありません。「＋ 素材を入れる」から入れられます。`));
    }
    if (list.some((a) => a.tmp)) {
      box.append(h('div', { class: 'unsaved-line' }, '未保存の素材があります（再読み込みで消えます）。',
        h('button', { type: 'button', class: 'mini save-tmp', disabled: !hasToken(), title: hasToken() ? '' : '設定で鍵を登録すると保存できます', onclick: () => saveSession() }, '保存')));
    }
  };
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
  box.addEventListener('dragleave', () => box.classList.remove('drag'));
  box.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); box.classList.remove('drag');
    const fl = [...(e.dataTransfer.files || [])].filter(isImage);
    if (fl.length) intake(fl, kind, path);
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
    const el = f.type === 'image' ? picker(f, prefix + f.id) : f.type === 'repeat' ? repeatField(f) : f.type === 'choice' ? choiceField(f, prefix + f.id) : textField(f, prefix + f.id);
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

// ---------- 案件・ブランドキット ----------
// ブランドキットの中身（draft）＝ assets/案件のid/project.json に書く形（name・tone・kit）
const draftFrom = (p) => ({ name: p.name, tone: p.tone ? clone(p.tone) : { colors: { ...p.colors } }, kit: clone(p.kit || {}) });
function projectFile(d) {
  const k = d.kit || {};
  const kit = {};
  if (k.logo) kit.logo = k.logo;
  if (k.art && k.art.trim()) kit.art = k.art;
  if (k.fonts && k.fonts.length) kit.fonts = k.fonts.map(({ family, file }) => ({ family, file }));
  const out = { name: d.name, tone: d.tone };
  if (Object.keys(kit).length) out.kit = kit;
  return `${JSON.stringify(out, null, 2)}\n`;
}
const dirty = () => !!S.draft && projectFile(S.draft) !== S.draftSaved;
const ymd = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
// 日本語の名前から、英数字のid（フォルダ名・ファイル名）を自動で作る
function autoId(name, fallback, taken) {
  const ascii = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  const base = ascii.length >= 3 ? ascii : `${fallback}-${ymd()}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
function buildProjects() {
  $('#project').replaceChildren(...R.projects.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: '__new' }, '＋ 新しい案件を作る'));
  if (S.project) $('#project').value = S.project.id;
}
// 保存のあと：一覧（公開ページ＋手元の写し）から、今の案件を取り直す
function refreshProject() {
  S.project = repoProject(S.project.id) || S.project;
  buildProjects();
}
async function selectProject(id) {
  S.project = repoProject(id) || R.projects[0];
  $('#project').value = S.project.id;
  S.draft = draftFrom(S.project);
  S.draftSaved = projectFile(S.draft);
  S.colorOver = {};
  setTone();
  kit.render();
  kit.msg('');
  S.preset = '';
  buildPresets();
  if (S.tpl) { await loadFonts(); await applyDefaults(); buildForm(); draw(); }
}
// ブランドキットで何か変えた：その場で右の画像に出す（what＝'tone'・'font'・'logo'・'kit'）
async function kitChanged(what) {
  setTone();
  kit.syncColors();
  if (what === 'font') await loadFonts();
  if (what === 'logo') buildForm();
  if (what !== 'kit' && S.tpl) draw();
}
async function saveKit() {
  if (!dirty()) return;
  kit.msg('保存中…');
  const text = projectFile(S.draft);
  try {
    await repoSave([{ path: `assets/${S.project.id}/project.json`, text }], `${S.draft.name}：ブランドキットを保存`);
  } catch (e) { kit.msg(e.message, true); return; }
  refreshProject();
  S.draftSaved = text;
  kit.render();
  kit.msg('保存しました');
}
async function resetKit() {
  S.draft = draftFrom(S.project);
  setTone();
  if (S.tpl) await loadFonts();
  kit.render();
  kit.msg('最後に保存した状態に戻しました');
  if (S.tpl) { buildForm(); draw(); }
}
const leaveOk = async () => !dirty() || (await ask('保存していない変更があります', 'ブランドキットに、保存していない変更があります。保存しないで進みますか？', [['go', '保存しないで進む', 'danger'], [null, '戻る', '']])) === 'go';
async function newProject() {
  if (!hasToken()) {
    if ((await ask('新しい案件を作る', '案件を作るには、先に「設定」で鍵を登録してください。', [['set', '設定を開く', 'main'], [null, '閉じる', '']])) === 'set') openSettings();
    return;
  }
  if (!(await leaveOk())) return;
  const name = await askText('新しい案件を作る', '案件の名前を入れてください（画面に出る名前です。あとはブランドキットで決めます）。', { placeholder: '例：〇〇スクール', ok: '作る' });
  if (!name) return;
  const id = autoId(name, 'anken', new Set(R.projects.map((p) => p.id)));
  say('案件を作っています…');
  try {
    await repoSave([{ path: `assets/${id}/project.json`, text: projectFile({ name, tone: clone(DEFAULT_TONE), kit: {} }) }], `新しい案件「${name}」を作成`);
  } catch (e) { say(e.message, true); return; }
  buildProjects();
  await selectProject(id);
  try { localStorage.setItem('rim.project', id); } catch (err) { /* 保存できなくても困らない */ }
  setQuery('');
  $('#kit').open = true;
  say(`案件「${name}」を作りました。ブランドキットで色やフォントを決めてください`);
}

// ---------- 素材を入れる・消す ----------
// 入力の中の画像（{ id, url, name }）を全部たどる
function eachImage(fn) {
  const walk = (o) => {
    for (const k of Object.keys(o || {})) {
      const v = o[k];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') { if (v.url && v.id) fn(o, k, v); else walk(v); }
    }
  };
  for (const st of Object.values(S.store)) walk(st.values);
}
const takenNames = () => new Set([...(S.project.assets || []).map((a) => a.file), ...S.session.map((a) => a.name)].map((n) => n.replace(/\.[^.]+$/, '')));
function addSession(items) {
  const out = items.map((it) => ({ id: `tmp:${it.key}`, name: it.name, kind: it.kind, src: it.blob, thumb: null, tmp: true }));
  S.session.push(...out);
  return out;
}
// items＝[{ name, kind, blob }]。1回の保存＝1つのコミット。戻り値：入った素材（失敗は null）
async function saveAssets(items) {
  const n = {};
  for (const it of items) n[it.kind] = (n[it.kind] || 0) + 1;
  const kinds = Object.keys(n);
  const what = kinds.length === 1 ? `${KIND_NAMES[kinds[0]].replace('・キャラ', '')}の素材を${items.length}枚追加` : `素材を${items.length}枚追加（${kinds.map((k) => `${KIND_NAMES[k].replace('・キャラ', '')}${n[k]}`).join('・')}）`;
  say('保存中…');
  try {
    await repoSave(items.map((it) => ({ path: `assets/${S.project.id}/${it.name}`, blob: it.blob })), `${S.project.name}：${what}`);
  } catch (e) { say(e.message, true); return null; }
  refreshProject();
  say(`${items.length}枚を保存しました（案件「${S.project.name}」の素材に入りました）`);
  return items.map((it) => assetView(S.project, S.project.assets.find((a) => a.file === it.name)));
}
// files＝画像のファイル。hint＝入れようとした欄の種類。path＝入れたらそのまま選ぶ欄（あれば）
async function intake(files, hint = 'any', path = null) {
  files = [...files].filter(isImage);
  if (!files.length) { say('画像のファイル（PNG・JPG・WebP・SVG）を入れてください', true); return; }
  const res = await openIntake(files, { hint, taken: takenNames(), projectName: S.project.name });
  if (!res || !res.items.length) return;
  let views = res.action === 'save' ? await saveAssets(res.items) : null;
  if (!views) {
    views = addSession(res.items);
    if (res.action === 'save') say(`${$('#status').textContent}（画像は「未保存」のまま入れてあります）`, true);
    else say(`${res.items.length}枚を入れました（未保存。再読み込みで消えます）`);
  }
  if (path && S.tpl) {
    const f = fieldAt(path);
    const want = f && (f.kind || 'any');
    const a = views.find((v) => want === 'any' || v.kind === want);
    if (a) await chooseImage(path, a).catch(() => say('この画像は読めませんでした', true));
  }
  kit.logos(); kit.assets();
  if (S.tpl) { buildForm(); draw(); }
}
// 未保存（試しに入れただけ）の素材を、まとめて保存する。使っている欄は、そのまま保存した素材に切り替わる
async function saveSession() {
  if (!S.session.length) return;
  const items = S.session.map((a) => ({ name: a.name, kind: a.kind, blob: a.src, old: a.id }));
  const views = await saveAssets(items);
  if (!views) return;
  const map = new Map(items.map((it, i) => [it.old, views[i]]));
  eachImage((o, k, v) => { const nv = map.get(v.id); if (nv) o[k] = { id: nv.id, url: v.url, name: nv.name }; });
  S.session = [];
  kit.logos(); kit.assets();
  if (S.tpl) buildForm();
}
async function removeAsset(a) {
  const clear = () => { eachImage((o, k, v) => { if (v.id === a.id) o[k] = null; }); kit.logos(); kit.assets(); if (S.tpl) { buildForm(); draw(); } };
  if (a.tmp) { S.session = S.session.filter((x) => x.id !== a.id); clear(); return; }
  if (!hasToken()) { say('設定で鍵を登録すると、素材を消せます', true); kit.msg('設定で鍵を登録すると、素材を消せます', true); return; }
  const used = await presetsUsing(S.project, a.name);
  const msg = used.length
    ? [`この素材は、文言セット「${used.map((p) => p.title || p.id).join('」「')}」で使われています。`, '消すと、その文言セットを開いたときに画像が出なくなります。消してよいですか？']
    : [`${KIND_NAMES[a.kind] || '素材'}「${a.name}」を消します。よいですか？`];
  if ((await ask('素材を消す', msg, [['del', '消す', 'danger'], [null, 'やめる', '']])) !== 'del') return;
  say('消しています…');
  try {
    await repoSave([{ path: `assets/${S.project.id}/${a.name}`, del: true }], `${S.project.name}：${(KIND_NAMES[a.kind] || '素材').replace('・キャラ', '')}の素材を1枚削除`);
  } catch (e) { say(e.message, true); return; }
  refreshProject();
  say('素材を消しました');
  clear();
}
// 自分の書体：書体のファイルと、project.json（最後に保存した中身＋この書体）を1つのコミットにする
async function addFont(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!fontFormat(file.name)) { kit.msg('書体のファイル（TTF・OTF・WOFF・WOFF2）を選んでください', true); return; }
  if (file.size > 20e6) { kit.msg(`この書体は重すぎて保存できません（${(file.size / 1e6).toFixed(1)}MB。上限は20MB）`, true); return; }
  const have = (S.draft.kit.fonts || []);
  let family = await askText('自分の書体を入れる', '使ってよい書体か（商用で使えるか・画像に使ってよいか）を確かめてから入れてください。プルダウンに出す呼び名を決めます。', { value: file.name.replace(/\.[^.]+$/, ''), ok: '入れる' });
  if (!family) return;
  family = family.replace(/["'\;{}]/g, '');
  while (fontInfo(family) || have.some((f) => f.family === family)) family += '（自分用）';
  let n = 1;
  while (have.some((f) => f.file === `fonts/font_${ymd()}_${n}.${ext}`)) n++;
  const fname = `fonts/font_${ymd()}_${n}.${ext}`;
  const saved = JSON.parse(S.draftSaved);
  const kitSaved = { ...(saved.kit || {}), fonts: [...((saved.kit || {}).fonts || []), { family, file: fname }] };
  const text = projectFile({ name: saved.name, tone: saved.tone, kit: kitSaved });
  kit.msg('保存中…');
  try {
    await repoSave([{ path: `assets/${S.project.id}/${fname}`, blob: file }, { path: `assets/${S.project.id}/project.json`, text }], `${S.project.name}：書体「${family}」を追加`);
  } catch (e) { kit.msg(e.message, true); return; }
  refreshProject();
  S.draftSaved = text;
  const entry = (S.project.kit.fonts || []).find((f) => f.file === fname);
  S.draft.kit.fonts = [...have, { ...entry }];
  await loadFonts();
  kit.render();
  kit.msg(`書体「${family}」を入れました。フォントのプルダウンで選べます`);
}
const kit = initKit({ S, dirty, changed: kitChanged, saveKit, resetKit, intake, removeAsset, saveSession, addFont, assets: (k) => assetsFor(k) });

// ---------- 文言セット（assets/案件のid/presets/名前.json） ----------
// 書き方は docs/文言セットの作り方.md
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
  renameState();
}
// 「名前を変える」は、文言セットを選んでいて・鍵があるときだけ押せる
function renameState() {
  const btn = $('#renamePreset');
  const key = hasToken();
  btn.disabled = !key || !S.preset;
  btn.title = !key ? '設定で鍵を登録すると使えます' : !S.preset ? '文言セットを選ぶと使えます' : '';
}
// 文言セットのファイルの title だけを差し替えた文字を作る（ほかは1文字も変えない）
function retitle(text, name) {
  const data = JSON.parse(text);
  const rest = (o) => { const c = { ...o }; delete c.title; return JSON.stringify(c); };
  const okText = (t) => { try { const d = JSON.parse(t); return d.title === name && rest(d) === rest(data); } catch (e) { return false; } };
  // "title": "…" をひとつずつ試して、いちばん外の title だけが変わるものを使う（values の中に title という項目があってもよいように）
  const re = /"title"(\s*:\s*)"(?:[^"\\]|\\.)*"/g;
  for (let m; (m = re.exec(text));) {
    const t = text.slice(0, m.index) + `"title"${m[1]}${JSON.stringify(name)}` + text.slice(m.index + m[0].length);
    if (okText(t)) return t;
  }
  // title が無いファイル（手で書いたもの）：いちばん前に足す
  const t = text.replace(/^(\s*\{)(\s*)/, (all, open, sp) => `${open}${sp || '\n  '}"title": ${JSON.stringify(name)},${sp || '\n  '}`);
  if (okText(t)) return t;
  return `${JSON.stringify({ title: name, ...Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'title')) }, null, 2)}\n`;
}
// 保存した文言セットの名前だけを変える（ファイル名＝id は変えない。リンクと out/ の画像がそのまま使える）
async function renamePreset() {
  if (!hasToken()) { say('設定で鍵を登録すると使えます', true); return; }
  const id = S.preset;
  if (!id) return;
  const list = S.project.presets || [];
  const cur = list.find((p) => p.id === id);
  let text;
  // いまの中身を GitHub から読む。読めなければ何もしない（古い中身で書き戻すより安全）
  try { text = await presetText(S.project, id); } catch (e) {
    say(e.kind === 'auth' ? e.message : 'いまの中身を読めませんでした。少し待ってからもう一度押してください。', true);
    return;
  }
  try { JSON.parse(text); } catch (e) { say('この文言セットのファイルの書き方がまちがっているので、名前を変えられません。', true); return; }
  const before = JSON.parse(text).title || (cur && cur.title) || id;
  const name = await askText('文言セットの名前を変える', '『保存した文言』のプルダウンに出る名前です。中身と画像は変わりません。', { value: before, ok: '保存', empty: true });
  if (!name || name === before) return;
  if (list.some((p) => p.id !== id && ((p.title || p.id) === name || p.id === name))) {
    await ask('同じ名前があります', '同じ名前がもうあります。別の名前にしてください。', [[null, '閉じる', 'main']]);
    return;
  }
  say('保存中…');
  try {
    await repoSave([{ path: `assets/${S.project.id}/presets/${id}.json`, text: retitle(text, name) }], `${S.project.name}：文言セットの名前を『${before}』→『${name}』に変更`);
  } catch (e) { say(e.message, true); return; }
  refreshProject();
  S.preset = id;
  buildPresets();
  say(`名前を『${name}』に変えました`);
}
$('#renamePreset').addEventListener('click', renamePreset);
// 今の入力を、文言セットの形にする
function presetData() {
  const notes = [];
  const img = (v, path) => {
    if (!v) return null;
    if (String(v.id).startsWith('repo:')) return v.name;
    notes.push(path); // 未保存の画像は、ファイルが無いので文言セットに入れられない
    return null;
  };
  const vals = (fields, src, prefix) => {
    const o = {};
    for (const f of fields) {
      const v = src[f.id];
      if (f.type === 'image') o[f.id] = img(v, prefix + f.id);
      else if (f.type === 'repeat') o[f.id] = (v || []).map((it, i) => vals(f.fields, it, `${prefix}${f.id}.${i}.`));
      else if (f.type === 'choice') o[f.id] = choiceOf(f, v);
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
  kit.render();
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
  await applyPreset(await repoPreset(S.project, id), id);
}
function setQuery(preset) {
  const q = new URLSearchParams();
  q.set('project', S.project.id);
  if (preset) q.set('preset', preset);
  history.replaceState(null, '', `${location.pathname}?${q}${location.hash}`);
}
$('#preset').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (!id) return;
  try { await loadPreset(id); setQuery(id); } catch (err) { console.error(err); say(err.message, true); buildPresets(); }
});
// 今の入力を、文言セットとしてGitHubに保存する（名前は日本語でよい。ファイル名は自動で英数字にする）
async function savePreset() {
  if (!hasToken()) { say('設定で鍵を登録すると保存できます（鍵が無いときは、下の「書き出す（コピー）」が使えます）', true); return; }
  const { data, skipped } = presetData();
  const list = S.project.presets || [];
  const cur = list.find((p) => p.id === S.preset);
  const name = await askText('この内容を文言セットとして保存', '名前を入れてください（日本語でよい。「保存した文言」のプルダウンに出る名前です）。', { value: cur ? (cur.title || cur.id) : '', placeholder: '例：1月の説明会の告知', ok: '保存' });
  if (!name) return;
  const hit = list.find((p) => (p.title || p.id) === name || p.id === name);
  if (hit && (await ask('同じ名前があります', `「${name}」は、もう保存してあります。上書きしますか？`, [['over', '上書きする', 'danger'], [null, 'やめる', '']])) !== 'over') return;
  const id = hit ? hit.id : autoId(name, 'set', new Set(list.map((p) => p.id)));
  say('保存中…');
  try {
    await repoSave([{ path: `assets/${S.project.id}/presets/${id}.json`, text: `${JSON.stringify({ title: name, ...data }, null, 2)}\n` }], `${S.project.name}：文言セット「${name}」を${hit ? '上書き' : '保存'}`);
  } catch (e) { say(e.message, true); return; }
  refreshProject();
  S.preset = id;
  buildPresets();
  setQuery(id);
  say(`文言セット「${name}」を保存しました（できあがりの画像は、数分後に自動で作られます）${skipped.length ? '。未保存の素材は入っていません（先に素材を保存してください）' : ''}`, skipped.length > 0);
}
$('#savePreset').addEventListener('click', savePreset);
$('#exportPreset').addEventListener('click', async () => {
  const { data, skipped } = presetData();
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const ta = $('#presetJson');
  ta.value = text;
  $('#presetOut').hidden = false;
  try { await navigator.clipboard.writeText(text); } catch (e) { ta.select(); document.execCommand('copy'); }
  const btn = $('#exportPreset');
  btn.textContent = 'コピーしました';
  setTimeout(() => { btn.textContent = '書き出す（コピー）'; }, 1800);
  $('#presetPath').textContent = `assets/${S.project.id}/presets/名前.json`;
  $('#presetSkip').textContent = skipped.length ? '未保存の素材は書き出せないので、「なし」になっています。' : '';
});

// ---------- 型・サイズ ----------
function buildTemplateCards() {
  const box = $('#templates');
  // カードは1回だけ作る（選び直すたびに作り直すと、その場で描いた小さな絵が消えてちらつく）
  if (box.children.length !== S.index.length) {
    box.replaceChildren(...S.index.map((t) => h('button', {
      type: 'button', class: 'tpl-card', dataset: { id: t.id }, onclick: () => { say(''); selectTemplate(t.id); },
    }, h('div', { class: 'th', style: `background-image:url("${t.thumb}")` }), h('span', {}, t.name))));
    drawThumbsSoon();
  }
  for (const c of box.children) c.classList.toggle('on', !!S.tpl && S.tpl.id === c.dataset.id);
}
// 型の小さな絵：今選んでいる案件のトンマナで、その場で描く（見本の文言・素材なし）。
// 描けるまで・描けなかったときは、用意してある thumb.png のまま。本番の画像（#stage の .ri-root）とは別に描く＝書き出しは変わらない。
let thumbTimer = 0;
function drawThumbsSoon() { clearTimeout(thumbTimer); thumbTimer = setTimeout(drawThumbs, 200); }
async function drawThumbs() {
  const tone = S.tone;
  if (!tone || !S.index) return;
  for (const card of [...$('#templates').children]) {
    const th = card.querySelector('.th');
    if (!th || !th.clientWidth) continue; // 隠れているあいだは描かない（出したときに描き直す）
    try {
      const tpl = await loadTemplate(card.dataset.id);
      if (tone !== S.tone) return; // 待っているあいだに色が変わった：新しいほうに任せる
      const size = tpl.def.sizes[0];
      const st = { size, tone, values: sampleValues(tpl.def.fields), adjust: {} };
      let host = th.querySelector('.th-live');
      if (!host) { host = h('span', { class: 'th-live' }); host.attachShadow({ mode: 'open' }); th.append(host); }
      const k = Math.min(th.clientWidth / size.w, th.clientHeight / size.h);
      const wrap = h('div', { style: `position:absolute;left:${(th.clientWidth - size.w * k) / 2}px;top:${(th.clientHeight - size.h * k) / 2}px;width:${size.w}px;height:${size.h}px;transform:scale(${k});transform-origin:0 0` });
      const root = render(tpl, st);
      wrap.append(root);
      host.shadowRoot.replaceChildren(h('style', {}, `${BASE_CSS}\n${toneCss(tone)}\n${tpl.css}`), wrap);
      fit(root, tpl, st);
      th.classList.add('live');
    } catch (e) { console.warn(e); th.classList.remove('live'); }
  }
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
  // 「背景・キャラクター生成」の画面にも同じ知らせを出す（素材を入れたときの結果が見えるように）
  const g = $('#genSay');
  if (g) { g.textContent = msg || ''; g.classList.toggle('err', !!err); }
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
// 案件を切り替える（保存していない変更があれば聞く）。切り替えたら true
async function changeProject(id) {
  if (!repoProject(id) || id === S.project.id) return id === S.project.id;
  if (!(await leaveOk())) return false;
  await selectProject(id);
  try { localStorage.setItem('rim.project', S.project.id); } catch (err) { /* 保存できなくても困らない */ }
  if (new URLSearchParams(location.search).has('preset')) setQuery('');
  return true;
}
$('#project').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (id === '__new') { e.target.value = S.project.id; await newProject(); return; }
  if (!(await changeProject(id))) e.target.value = S.project.id;
});
window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = '保存していない変更があります'; } });
// 貼り付け（Ctrl/⌘＋V）：Geminiなどでコピーした画像を、そのまま素材として受ける
document.addEventListener('paste', (e) => {
  const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter(isImage);
  if (!files.length || document.querySelector('.modal-back')) return;
  e.preventDefault();
  intake(files, 'any');
});

// ---------- 設定（保存に使う鍵） ----------
function keyState() {
  const on = hasToken();
  $('#openSettings').classList.toggle('on', on);
  $('#keyState').textContent = on ? '保存できます' : '鍵が未登録（見る・試す・書き出すだけ）';
  $('#savePreset').disabled = !on;
  $('#savePresetNote').hidden = on;
  renameState();
}
function afterKey() {
  keyState();
  if (S.project) { kit.render(); if (S.tpl) buildForm(); }
}
function openSettings() {
  const t = target();
  const state = h('p', { class: 'modal-msg', id: 'tokenState' });
  const input = h('input', { type: 'password', class: 'modal-input', id: 'tokenInput', placeholder: 'github_pat_ で始まる文字を貼る', autocomplete: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'hint', id: 'tokenMsg' });
  const show = () => { state.textContent = hasToken() ? '鍵：登録済み（このブラウザの中だけに覚えています）' : '鍵：まだ登録していません'; clear.hidden = !hasToken(); };
  const clear = h('button', { type: 'button', class: 'mini ghost', id: 'tokenClear', onclick: () => { setToken(''); show(); msg.textContent = '鍵を消しました'; afterKey(); } }, 'このブラウザから鍵を消す');
  const reg = h('button', { type: 'button', class: 'mini', id: 'tokenSave' }, '登録');
  reg.addEventListener('click', async () => {
    const v = input.value.trim();
    if (!v) { input.focus(); return; }
    msg.textContent = '確かめています…'; msg.classList.remove('warnline');
    try { await checkToken(v); } catch (e) { msg.textContent = e.kind === 'net' || e.kind === 'http' ? 'GitHubにつながりませんでした。少し待ってからもう一度押してください。' : e.message; msg.classList.add('warnline'); return; }
    setToken(v);
    input.value = '';
    show();
    msg.textContent = '登録しました。これで「保存」が押せます。';
    afterKey();
  });
  // --- Claude の鍵（背景・キャラクター生成で使う）。GitHub の鍵とは別の名前で、このブラウザの中だけに覚える ---
  const cState = h('p', { class: 'modal-msg', id: 'claudeState' });
  const cInput = h('input', { type: 'password', class: 'modal-input', id: 'claudeInput', placeholder: 'Claude の鍵（API キー）を貼る', autocomplete: 'off', spellcheck: 'false' });
  const cMsg = h('p', { class: 'hint', id: 'claudeMsg' });
  const cShow = () => { cState.textContent = hasClaudeKey() ? '鍵：登録済み（このブラウザの中だけに覚えています）' : '鍵：まだ登録していません（無くても、入れた文をそのまま使って作れます）'; cClear.hidden = !hasClaudeKey(); };
  const cClear = h('button', { type: 'button', class: 'mini ghost', id: 'claudeClear', onclick: () => { setClaudeKey(''); cShow(); cMsg.textContent = 'Claude の鍵を消しました'; cMsg.classList.remove('warnline'); } }, '鍵を消す');
  const cReg = h('button', { type: 'button', class: 'mini', id: 'claudeSave' }, '登録');
  cReg.addEventListener('click', async () => {
    const v = cInput.value.trim();
    if (!v) { cInput.focus(); return; }
    cMsg.textContent = '確かめています…'; cMsg.classList.remove('warnline');
    cReg.disabled = true;
    try { await checkClaudeKey(v); } catch (e) { cMsg.textContent = e.message; cMsg.classList.add('warnline'); return; } finally { cReg.disabled = false; }
    setClaudeKey(v);
    cInput.value = '';
    cShow();
    cMsg.textContent = '登録しました。「背景・キャラクター生成」で、文を整えてから作れます。';
  });
  const claude = h('div', { class: 'settings-sec', id: 'claudeSec' },
    h('h4', {}, 'Claude の鍵（背景・キャラクター生成で使う）'),
    cState,
    h('div', { class: 'modal-row' }, cInput, cReg),
    cMsg,
    h('p', { class: 'hint' }, '鍵は、このブラウザの中だけに置きます。入れた文は、プロンプトを作るときに Anthropic に送られます。'),
    h('details', { class: 'howkey' }, h('summary', {}, 'Claude の鍵の作り方（Claude Console の画面で）'),
      h('ol', {},
        h('li', {}, h('a', { href: 'https://platform.claude.com/', target: '_blank', rel: 'noopener' }, 'Claude Console を開く'), '（ログインした状態で。チャットの Claude とは別の画面です）'),
        h('li', {}, '「API keys」のページで、新しい鍵を作る（名前は好きなもの。例：rich-image-maker）'),
        h('li', {}, '出てきた鍵をコピーして、上の欄に貼って「登録」（鍵が見えるのは作ったときの1回だけです）'),
        h('li', {}, '使った分だけお金がかかります（1回の「プロンプトを作る」で数円ほど）。「Billing」で残高を入れておきます')),
      h('p', { class: 'hint' }, '鍵は人に見せない・チャットに貼らない。')),
    h('div', { class: 'modal-btns' }, cClear));
  const body = h('div', { class: 'settings' }, h('h4', {}, '保存用の鍵（GitHub）'), state,
    h('p', { class: 'modal-msg' }, '画面の「保存」は、このツールの置き場（GitHub）に直接書き込みます。そのための鍵を、はじめに1回だけ登録します。鍵は、このブラウザの中だけに覚えます。'),
    h('div', { class: 'modal-row' }, input, reg),
    msg,
    h('details', { class: 'howkey' }, h('summary', {}, '鍵の作り方（GitHubの画面で）'),
      h('ol', {},
        h('li', {}, h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, '鍵を作る画面を開く'), '（GitHubにログインした状態で。「New fine-grained personal access token」という画面です）'),
        h('li', {}, h('b', {}, 'Token name'), '：好きな名前（例：rich-image-maker）'),
        h('li', {}, h('b', {}, 'Resource owner'), `：${t.owner}`),
        h('li', {}, h('b', {}, 'Expiration'), '：期限なしで使うなら「No expiration」。期限を付けるなら「Custom」を選んで日付を入れる'),
        h('li', {}, h('b', {}, 'Repository access'), `：「Only select repositories」を選んで、${t.repo} だけを選ぶ`),
        h('li', {}, h('b', {}, 'Permissions'), '：「Repository permissions」の「Contents」を「Read and write」にする（「Metadata」は自動で「Read-only」になります。ほかは触らない）'),
        h('li', {}, '「Generate token」を押す → 出てきた github_pat_ で始まる文字をコピーして、上の欄に貼って「登録」')),
      h('p', { class: 'hint' }, '鍵は人に見せない・チャットに貼らない。期限を付けた鍵は、期限が切れたら同じ手順で作り直して登録し直します。')),
    h('div', { class: 'modal-btns' }, clear),
    claude,
    h('div', { class: 'modal-btns' }, h('button', { type: 'button', class: 'mini ghost', id: 'settingsClose', onclick: () => m.close(null) }, '閉じる')));
  const m = modal('設定', body, { wide: true, id: 'settings' });
  show();
  cShow();
}
$('#openSettings').addEventListener('click', openSettings);

// ---------- 上のメニュー：背景・キャラクター生成（#gen）・ポップアップ2つ ----------
// 「背景・キャラクター生成」は、同じページの中で <main> と入れ替えて出す（#gen）。元の画面は隠すだけ＝入力中の中身は消えない。
let cameIn = false; // このページの中でメニューから入った（＝ブラウザの「戻る」で元の画面に戻れる）
const inGen = () => location.hash === '#gen';
function showView() {
  const g = inGen();
  $('main.main').hidden = g;
  $('#gen').hidden = !g;
  $('#openGen').classList.toggle('on', g);
  if (g) gen.show(); else { layout(); drawThumbsSoon(); }
}
function openGen() { if (!inGen()) { cameIn = true; location.hash = 'gen'; } }
function closeGen() {
  if (!inGen()) return;
  if (cameIn) { cameIn = false; history.back(); return; }
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  showView();
}
window.addEventListener('hashchange', showView);
// 少しのあいだ枠を光らせる（ポップアップから飛んできた場所）
function flash(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  clearTimeout(el._flash);
  el._flash = setTimeout(() => el.classList.remove('flash'), 2000);
}
// ブランドキットを開いて、その中の場所へ（where＝'art'：5 絵柄・キャラの説明／'assets'：6 素材）
async function openKit(where) {
  if (inGen()) { history.replaceState(null, '', `${location.pathname}${location.search}`); cameIn = false; showView(); }
  if (!$('#kit').open) { $('#kit').open = true; await new Promise((r) => setTimeout(r, 150)); } // 開いた中身（部品の見本）が並ぶのを待つ
  flash($(where === 'assets' ? '#kitSec6' : '#kitSec5'));
}
// 「キャラクターを入れる場所」のボタンから飛ぶ
async function goPlace(where) {
  if (where === 'gen') { openGen(); return; }
  if (where === 'assets' || where === 'art') { await openKit(where); return; }
  if (inGen()) { history.replaceState(null, '', `${location.pathname}${location.search}`); cameIn = false; showView(); }
  flash($('#form .group') || $('#form'));
}
const gen = initGen({ S, intake, openSettings, openKit, changeProject, back: closeGen });
$('#openGen').addEventListener('click', () => (inGen() ? closeGen() : openGen()));
$('#openHelpTpl').addEventListener('click', () => openTplHelp(S.index || []));
$('#openHelpChar').addEventListener('click', () => openCharHelp(goPlace));
// ページのどこに落としても、画像がブラウザで開いてしまわないようにする
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());

// ---------- はじまり ----------
async function init() {
  const j = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${u} が読めません`); return r.json(); });
  [, S.index] = await Promise.all([loadRepo(), j('templates/index.json')]);
  if (!R.projects.length) throw new Error('案件がありません。assets/ に案件のフォルダを作ってください。');
  buildProjects();
  keyState();
  // ?project=案件のid&preset=文言セットの名前 で、文言が入った状態で開く（?p= ?t= は短い書き方）
  const q = new URLSearchParams(location.search);
  let last = null; // 前に選んだ案件を覚えておく（この端末だけ）
  try { last = localStorage.getItem('rim.project'); } catch (e) { /* 読めなくても困らない */ }
  await selectProject(q.get('project') || q.get('p') || last || R.projects[0].id);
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
  setColors: (c) => { Object.assign(S.colorOver, c); setTone(); kit.render(); draw(); },
  R, kit, gen, dirty, saveKit, intake, addSession, saveAssetsForTest: saveAssets, gemText: (k) => { $('#gemKind').value = k; return kit.gemText(); },
  // 文字の飾りの確認用：入力欄の a〜b 文字目を選ぶ／今の欄の値（記号つき）／飾りを抜いた文字
  select: (path, a, b) => { const ed = document.querySelector(`#form .fld[data-path="${path}"] .ed`); ed.focus(); setSel(ed, a, b); D.sel = [a, b]; return ed.textContent.length; },
  deco: decoApply, plain,
  small: () => [...document.querySelectorAll('#form .fld.small')].map((e) => e.dataset.path),
  pickAsset: async (path, a) => { await chooseImage(path, a); buildForm(); draw(); },
  pick: async (path, file) => { const a = assetsFor('any').find((x) => x.name === file); await chooseImage(path, a); buildForm(); draw(); },
  warns: () => [...document.querySelectorAll('#form .fld.over')].map((e) => e.dataset.path),
};
window.RIM.ready = init().then(async () => {
  showView();
  // 型の小さな絵のために、全部の型を先に読んでおく（あとから読むと、ページを離れるときに読みかけが残る）
  await Promise.all(S.index.map((t) => loadTemplate(t.id).catch(() => null)));
  clearTimeout(thumbTimer);
  await drawThumbs();
}).catch((e) => {
  console.error(e);
  $('main.main').replaceChildren(h('div', { class: 'fatal' }, `読み込めませんでした：${e.message}`));
  throw e;
});
