// 画面（左の入力・右のプレビュー）。型の中身は知らない。template.json から入力欄を作る。

import { loadTemplate, ensureFonts, waitFonts, render, fit, BASE_CSS, DEFAULT_COLORS, isEmpty } from './engine.js';
import { loadImage, loadThumb, remember } from './images.js';
import { exportPng } from './export.js';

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
const COLOR_KEYS = [['main', 'メインの色'], ['accent', 'アクセントの色'], ['text', '文字の色'], ['em', '強調の色']];

const S = {
  manifest: null, index: null, project: null, colors: null,
  tpl: null, size: null, fontCss: '', store: {}, session: [], root: null, token: 0,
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
  return { size: S.size, colors: S.colors, values: cur().values, adjust: cur().adjust };
}
function showWarns(warns) {
  for (const el of document.querySelectorAll('#form .fld[data-path]')) el.classList.toggle('over', warns.has(el.dataset.path));
}
function draw() {
  if (!S.tpl) return;
  const token = ++S.token;
  const root = render(S.tpl, state());
  if (S.root) S.root.replaceWith(root); else shadow.append(root);
  S.root = root;
  showWarns(fit(root, S.tpl, state()));
  S.fontsReady = waitFonts(root, S.tpl.def.fonts).then(() => {
    if (token === S.token) showWarns(fit(root, S.tpl, state()));
  });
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
  const input = multi
    ? h('textarea', { rows: f.rows || 2, spellcheck: 'false' })
    : h('input', { type: 'text', spellcheck: 'false' });
  input.value = getVal(path) || '';
  input.addEventListener('input', () => { setVal(path, input.value); draw(); });
  return h('div', { class: `fld ${f.width || ''}`, dataset: { path } },
    h('label', {}, f.label),
    input,
    f.rich && h('div', { class: 'tip' }, '強調したい語は **語** のように囲みます'),
    h('div', { class: 'warn' }, '長すぎます（これ以上は小さくできません。文字を減らすか、改行してください）'));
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
  const wrap = h('div', { class: 'fld' }, h('div', { class: 'lb' }, `${f.label}（${f.min}〜${f.max}個）`));
  const items = getVal(f.id);
  items.forEach((_, i) => {
    const del = h('button', { type: 'button', disabled: items.length <= f.min, onclick: () => { items.splice(i, 1); buildForm(); draw(); } }, '削除');
    const up = h('button', { type: 'button', disabled: i === 0, title: '上へ', onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; buildForm(); draw(); } }, '↑');
    const body = h('div', { class: 'rep-item' }, h('div', { class: 'rep-head' }, `${f.itemLabel || f.label} ${i + 1}`, h('span', {}, up, del)));
    body.append(...fieldRows(f.fields, `${f.id}.${i}.`));
    wrap.append(body);
  });
  wrap.append(h('button', { type: 'button', class: 'rep-add', disabled: items.length >= f.max, onclick: () => { items.push(newItem(f)); buildForm(); draw(); } }, `＋ ${f.itemLabel || f.label}を足す`));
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
    inp.addEventListener('input', () => { S.colors[k] = inp.value; code.textContent = inp.value; showColors(); draw(); });
    box.append(h('label', {}, inp, h('span', {}, lab, h('br'), code)));
  }
  showColors();
}
function showColors() {
  $('#colorDots').replaceChildren(...COLOR_KEYS.map(([k]) => h('i', { style: `background:${S.colors[k]}` })));
  $('#colorJson').value = JSON.stringify({ name: S.project.name, colors: S.colors }, null, 2);
  $('#pjPath').textContent = `assets/${S.project.id}/project.json`;
}
async function selectProject(id) {
  S.project = S.manifest.projects.find((p) => p.id === id) || S.manifest.projects[0];
  $('#project').value = S.project.id;
  S.colors = { ...DEFAULT_COLORS, ...(S.project.colors || {}) };
  buildColors();
  if (S.tpl) { await applyDefaults(); buildForm(); draw(); }
}

// ---------- 型・サイズ ----------
function buildTemplateCards() {
  $('#templates').replaceChildren(...S.index.map((t) => h('button', {
    type: 'button', class: `tpl-card ${S.tpl && S.tpl.id === t.id ? 'on' : ''}`, onclick: () => selectTemplate(t.id),
  }, h('div', { class: 'th', style: `background-image:url("${t.thumb}")` }), h('span', {}, t.name))));
}
function buildSizes() {
  $('#sizes').replaceChildren(...S.tpl.def.sizes.map((s) => h('button', {
    type: 'button', class: s.id === S.size.id ? 'on' : '', onclick: () => { S.size = s; buildSizes(); layout(); draw(); },
  }, s.label || `${s.w}×${s.h}`)));
}
async function selectTemplate(id) {
  const tpl = await loadTemplate(id);
  S.fontCss = await ensureFonts(tpl.def.fonts).catch((e) => { say('フォントが読めません（ネット接続を確認）', true); return ''; });
  S.tpl = tpl;
  if (!S.store[id]) S.store[id] = { values: sampleValues(tpl.def.fields), adjust: {}, project: null };
  S.size = tpl.def.sizes[0];
  styleEl.textContent = `${BASE_CSS}\n${tpl.css}`;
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
function fileName() {
  const d = new Date();
  const clean = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '');
  return `${clean(S.project.name)}_${clean(S.tpl.def.name)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.png`;
}
async function makePng() {
  await S.fontsReady;
  fit(S.root, S.tpl, state());
  return exportPng(S.root, S.tpl, S.size, S.fontCss);
}
$('#download').addEventListener('click', async () => {
  const btn = $('#download');
  btn.disabled = true; say('書き出し中…');
  try {
    const blob = await makePng();
    const a = h('a', { href: URL.createObjectURL(blob), download: fileName() });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    say(`保存しました：${a.download}`);
  } catch (e) {
    console.error(e); say(`書き出せませんでした：${e.message}`, true);
  } finally { btn.disabled = false; }
});
$('#copyColors').addEventListener('click', async () => {
  const ta = $('#colorJson');
  try { await navigator.clipboard.writeText(ta.value); } catch (e) { ta.select(); document.execCommand('copy'); }
  $('#copyColors').textContent = 'コピーしました';
  setTimeout(() => { $('#copyColors').textContent = 'コピー'; }, 1500);
});
$('#resetColors').addEventListener('click', () => { S.colors = { ...DEFAULT_COLORS, ...(S.project.colors || {}) }; buildColors(); draw(); });
$('#project').addEventListener('change', (e) => selectProject(e.target.value));
// ページのどこに落としても、画像がブラウザで開いてしまわないようにする
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());

// ---------- はじまり ----------
async function init() {
  const j = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${u} が読めません`); return r.json(); });
  [S.manifest, S.index] = await Promise.all([j('assets/manifest.json'), j('templates/index.json')]);
  if (!S.manifest.projects.length) throw new Error('案件がありません。assets/ に案件のフォルダを作ってください。');
  $('#project').replaceChildren(...S.manifest.projects.map((p) => h('option', { value: p.id }, p.name)));
  const q = new URLSearchParams(location.search);
  await selectProject(q.get('p') || S.manifest.projects[0].id);
  await selectTemplate(S.index.some((t) => t.id === q.get('t')) ? q.get('t') : S.index[0].id);
}

// 確認用（scripts/check.mjs から使う）
window.RIM = {
  S, draw, buildForm, selectProject, selectTemplate, makePng, isEmpty,
  values: () => cur().values, adjust: () => cur().adjust,
  setColors: (c) => { Object.assign(S.colors, c); buildColors(); draw(); },
  pick: async (path, file) => { const a = assetsFor('any').find((x) => x.name === file); await chooseImage(path, a); buildForm(); draw(); },
  warns: () => [...document.querySelectorAll('#form .fld.over')].map((e) => e.dataset.path),
};
window.RIM.ready = init().catch((e) => {
  console.error(e);
  $('.main').replaceChildren(h('div', { class: 'fatal' }, `読み込めませんでした：${e.message}`));
  throw e;
});
