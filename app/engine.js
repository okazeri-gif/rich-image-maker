// 型（テンプレート）を読み込み、入力された値を差し込んで描く本体。
// 型を足しても、このファイルは書き換えない（docs/型の作り方.md を参照）。
// 見た目（色・飾り）は案件のトンマナが決める（app/tone.js）。文字の飾りの記法は app/rich.js。

import { toHtml } from './rich.js';
import { DEFAULT_COLORS, resolveTone, toneRoot, fxHtml } from './tone.js';
import { googleUrl, fixSingleWeight } from './fonts.js';

export { DEFAULT_COLORS };

export const BASE_CSS = `
.ri-root{all:initial;display:block;position:relative;overflow:hidden;box-sizing:border-box;
  width:var(--W);height:var(--H);background:#fff;color:var(--c-text);
  font-family:"Noto Sans JP",sans-serif;font-size:16px;line-height:1.2;font-weight:400;
  text-align:left;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:none}
.ri-root *,.ri-root *::before,.ri-root *::after{box-sizing:border-box;margin:0;padding:0}
.ri-root img{display:block}
`;

const tplCache = new Map();
const fontCache = new Map();

export async function loadTemplate(id) {
  if (tplCache.has(id)) return tplCache.get(id);
  const base = `templates/${id}/`;
  const get = (f, as) => fetch(base + f, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`${base}${f} が読めません`);
    return r[as]();
  });
  const p = Promise.all([get('template.json', 'json'), get('template.html', 'text'), get('template.css', 'text')])
    .then(([def, html, css]) => ({ id, def, html, css }));
  tplCache.set(id, p);
  return p;
}

export const fontCssUrl = googleUrl;

// Google Fonts の CSS を文字として取り、ページに入れる。同じ文字を書き出しでも使う。
// 一覧に無い名前（自分で入れた書体）は、ここでは読まない（app/app.js が案件の書体として入れる）
export async function ensureFonts(fonts) {
  const url = googleUrl(fonts);
  if (!url) return '';
  if (!fontCache.has(url)) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error('フォントの一覧が読めません');
      return r.text();
    }).then((raw) => {
      const css = fixSingleWeight(raw);
      const st = document.createElement('style');
      st.dataset.riFonts = url;
      st.textContent = css;
      document.head.appendChild(st);
      return css;
    });
    p.catch(() => fontCache.delete(url));
    fontCache.set(url, p);
  }
  return fontCache.get(url);
}

// 画面に出ている文字ぶんのフォントが届くのを待つ
export async function waitFonts(root, fonts) {
  const text = root.textContent || '';
  const jobs = [];
  for (const [fam, ws] of Object.entries(fonts || {})) {
    for (const w of ws) jobs.push(document.fonts.load(`${w} 40px "${fam}"`, text).catch(() => {}));
  }
  await Promise.all(jobs);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 文字の飾り（**強調**・__下線__・{太:}・{大:}・{main:} など）をHTMLにする。記法は app/rich.js
export const richHtml = toHtml;

export const isEmpty = (v) => v == null
  || (typeof v === 'string' && v.trim() === '')
  || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && !Array.isArray(v) && !v.url);

function substitute(node, scope, prefix, def) {
  const src = node.nodeValue;
  if (!src.includes('{{')) return;
  const parts = src.split(/\{\{\s*([^{}\s]+)\s*\}\}/);
  const tpl = document.createElement('template');
  let html = '';
  const used = [];
  parts.forEach((p, i) => {
    if (i % 2 === 0) { html += esc(p); return; }
    const v = scope[p];
    if (typeof v === 'string' || typeof v === 'number') {
      const fd = p in scope.__own ? fieldDef(def, prefix + p) : fieldDef(def, p);
      html += toHtml(v, { emUl: !!(fd && fd.emUnderline) });
      used.push(p);
    }
  });
  tpl.innerHTML = html;
  const parent = node.parentNode;
  parent.replaceChild(tpl.content, node);
  const real = used.filter((u) => u[0] !== '#').map((u) => (u in scope.__own ? prefix : '') + u);
  if (real.length && parent.nodeType === 1) {
    parent.setAttribute('data-f', [parent.getAttribute('data-f'), ...real].filter(Boolean).join(' '));
  }
}

function processEl(el, scope) {
  const cond = el.getAttribute('data-if');
  if (cond != null) {
    const ok = cond.split(/\s+/).filter(Boolean).every((c) => (c[0] === '!' ? isEmpty(scope[c.slice(1)]) : !isEmpty(scope[c])));
    if (!ok) { el.remove(); return false; }
  }
  // data-class="クラス名: 条件 条件"：条件が全部そろったときだけ、そのクラスを付ける（条件の書き方は data-if と同じ）
  const cls = el.getAttribute('data-class');
  if (cls != null) {
    const [name, cond = ''] = cls.split(':');
    if (cond.split(/\s+/).filter(Boolean).every((c) => (c[0] === '!' ? isEmpty(scope[c.slice(1)]) : !isEmpty(scope[c])))) el.classList.add(name.trim());
    el.removeAttribute('data-class');
  }
  const img = el.getAttribute('data-img');
  if (img != null) {
    const v = scope[img];
    if (isEmpty(v)) { el.remove(); return false; }
    el.setAttribute('data-u', v.url);
    if (el.tagName === 'IMG') { el.src = v.url; el.alt = ''; el.draggable = false; }
    else el.style.backgroundImage = `url("${v.url}")`;
  }
  return true;
}

function flagClasses(el, fields, scope) {
  for (const f of fields) el.classList.add((isEmpty(scope[f.id]) ? 'no-' : 'has-') + f.id);
}

function walk(node, scope, prefix, def) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 3) { substitute(child, scope, prefix, def); continue; }
    if (child.nodeType !== 1) continue;
    const rep = child.getAttribute('data-repeat');
    if (rep != null) {
      const items = Array.isArray(scope[rep]) ? scope[rep] : [];
      const fdef = (def.fields || []).find((f) => f.id === rep);
      items.forEach((item, i) => {
        const c = child.cloneNode(true);
        c.removeAttribute('data-repeat');
        c.setAttribute('data-i', i);
        c.style.setProperty('--i', i);
        node.insertBefore(c, child);
        const own = { ...item, '#': String(i + 1), '##': String(i + 1).padStart(2, '0'), '#first': i === 0 ? '1' : '' };
        const sub = Object.assign(Object.create(scope), own, { __own: own });
        if (fdef) flagClasses(c, fdef.fields || [], sub);
        if (processEl(c, sub)) walk(c, sub, `${rep}.${i}.`, def);
      });
      child.remove();
      continue;
    }
    if (!processEl(child, scope)) continue;
    walk(child, scope, prefix, def);
  }
}

// st = { size:{w,h,id}, tone（resolveTone の戻り値。無ければ colors:{main,accent,text,em} から作る）, values:{}, adjust:{} }
export function render(tpl, st) {
  const { def } = tpl;
  const root = document.createElement('div');
  root.className = `ri-root tpl-${tpl.id}`;
  root.setAttribute('data-size', st.size.id);
  const tone = st.tone || resolveTone({ colors: st.colors });
  const tr = toneRoot(tone);
  const vars = { '--W': `${st.size.w}px`, '--H': `${st.size.h}px`, ...tr.vars };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.classList.add(...tr.classes);
  for (const [k, v] of Object.entries(tr.attrs)) root.setAttribute(k, v);

  const values = st.values || {};
  for (const f of def.fields || []) {
    if (f.type === 'repeat') {
      const n = (values[f.id] || []).length;
      root.style.setProperty(`--n-${f.id}`, n);
      root.setAttribute(`data-n-${f.id}`, n);
    }
    // 選ぶ項目（type: "choice"）：選んだ値を「項目のid-値」のクラスにして付ける。選んでいない・知らない値なら default
    if (f.type === 'choice') root.classList.add(`${f.id}-${choiceOf(f, values[f.id])}`);
    if (f.type === 'image' && f.adjust) {
      const a = (st.adjust || {})[f.id] || {};
      root.style.setProperty(`--${f.id}-x`, `${a.x || 0}px`);
      root.style.setProperty(`--${f.id}-y`, `${a.y || 0}px`);
      root.style.setProperty(`--${f.id}-s`, a.s || 1);
    }
  }
  flagClasses(root, def.fields || [], values);

  root.insertAdjacentHTML('beforeend', tpl.html);
  const scope = Object.assign(Object.create(null), values, { __own: values });
  walk(root, scope, '', def);
  for (const el of root.querySelectorAll('[data-num]')) wrapNumbers(el);
  // 背景の飾り：<div class="t-fx" data-fx="ground か hero" data-box="幅 高さ"> の中を、案件のトンマナで描く
  for (const el of root.querySelectorAll('[data-fx]')) {
    const [w, h] = (el.getAttribute('data-box') || `${st.size.w} ${st.size.h}`).split(/[\sx×]+/).map(Number);
    const fx = fxHtml(tone, el.getAttribute('data-fx') === 'hero' ? 'hero' : 'ground', w, h, tpl.id);
    el.innerHTML = fx.html;
    el.classList.toggle('rays', fx.rays);
  }
  return root;
}

// data-num の付いた要素：文字の中の数字（12／20:00／1,000 など）を <span class="num"> で包む。
// 型のCSSが .num を大きくすれば「数字だけひと回り大きい」見出しになる。
const NUM_RE = /[0-9０-９]+(?:[.,:：/／][0-9０-９]+)*/g;
function wrapNumbers(el) {
  for (const n of textNodes(el)) {
    const t = n.nodeValue;
    NUM_RE.lastIndex = 0;
    if (!NUM_RE.test(t)) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    NUM_RE.lastIndex = 0;
    for (let m = NUM_RE.exec(t); m; m = NUM_RE.exec(t)) {
      if (m.index > last) frag.append(t.slice(last, m.index));
      const sp = document.createElement('span');
      sp.className = 'num';
      sp.textContent = m[0];
      frag.append(sp);
      last = m.index + m[0].length;
    }
    if (last < t.length) frag.append(t.slice(last));
    n.parentNode.replaceChild(frag, n);
  }
}

// 選ぶ項目の今の値（選んでいない・知らない値なら default、それも無ければ最初の選択肢）
export function choiceOf(f, v) {
  const opts = (f.options || []).map((o) => o.value);
  return opts.includes(v) ? v : (opts.includes(f.default) ? f.default : opts[0]);
}

function fieldDef(def, path) {
  const [a, , c] = path.split('.');
  const top = (def.fields || []).find((f) => f.id === a);
  if (!top) return null;
  return c ? (top.fields || []).find((f) => f.id === c) : top;
}

// 自動で折る位置：この文字のすぐ後ろ
const BREAK_AFTER = '・、！？」!?';

function textNodes(el) {
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = tw.nextNode(); n; n = tw.nextNode()) out.push(n);
  return out;
}
// 折れる位置の一覧（文の最後は除く）
function breakSpots(el) {
  const nodes = textNodes(el);
  const total = nodes.reduce((a, n) => a + n.nodeValue.length, 0);
  const spots = [];
  let seen = 0;
  nodes.forEach((n, ni) => {
    const t = n.nodeValue;
    for (let i = 0; i < t.length; i++) {
      if (BREAK_AFTER.includes(t[i]) && seen + i + 1 < total) spots.push([ni, i + 1]);
    }
    seen += t.length;
  });
  return spots;
}
function putBreak(el, [ni, off]) {
  const n = textNodes(el)[ni];
  const br = document.createElement('br');
  br.setAttribute('data-fit-br', '');
  if (off >= n.nodeValue.length) n.parentNode.insertBefore(br, n.nextSibling);
  else n.parentNode.insertBefore(br, n.splitText(off));
  return br;
}
function dropBreak(br) {
  const p = br.parentNode;
  if (!p) return;
  br.remove();
  p.normalize();
}
// 2行に折る。折れる位置のうち、長い方の行がいちばん短くなる所を選ぶ。折れなければ null
function autoBreak(el) {
  if (el.querySelector('br')) return null; // 入力した改行があれば、それに任せる
  const spots = breakSpots(el);
  let best = null, bestW = Infinity;
  for (const sp of spots) {
    const br = putBreak(el, sp);
    const w = el.scrollWidth;
    dropBreak(br);
    if (w < bestW) { bestW = w; best = sp; }
  }
  return best ? putBreak(el, best) : null;
}

// data-fit の付いた要素を、はみ出さなくなるまで小さくする。
// data-fit-group="名前" が同じ要素は、いちばん小さいものに全部そろえる。
// さらに data-fit-wrap="40" があれば、そろえた大きさが40pxを切るとき、長いものを2行に折って大きさを保つ。
// 戻り値：下限でも入らなかった項目（"headline" や "items.2.title"）の集まり
export function fit(root, tpl, st) {
  const warns = new Set();
  for (const br of [...root.querySelectorAll('br[data-fit-br]')]) dropBreak(br);
  const setFit = (el, s) => el.style.setProperty('--fit', s.toFixed(4));
  const one = (el) => {
    const paths = new Set();
    for (const n of [el, ...el.querySelectorAll('[data-f]')]) {
      (n.getAttribute('data-f') || '').split(' ').filter(Boolean).forEach((p) => paths.add(p));
    }
    let min = parseFloat(el.getAttribute('data-fit'));
    let base = 1;
    for (const p of paths) {
      const fd = fieldDef(tpl.def, p);
      if (Number.isNaN(min) && fd && fd.fitMin) min = fd.fitMin;
      const a = (st.adjust || {})[p.split('.')[0]];
      if (fd && fd.sizeAdjust && a && a.scale) base = a.scale;
    }
    if (Number.isNaN(min)) min = 0.6;
    min = Math.min(min, base);
    const inSel = el.getAttribute('data-fit-in');
    const box = inSel ? el.closest(inSel) : null;
    const over = (s) => {
      setFit(el, s);
      const mw = parseFloat(el.getAttribute('data-fit-w')) || el.clientWidth;
      const mh = parseFloat(el.getAttribute('data-fit-h')) || Infinity;
      if (el.scrollWidth > mw + 1 || el.scrollHeight > mh + 1) return true;
      // data-fit-in="セレクタ"：その先祖の高さから、中身がはみ出していないかも見る
      return !!box && (box.scrollHeight > box.clientHeight + 1 || [...box.children].some((c) => c.offsetHeight > box.clientHeight + 1));
    };
    if (!over(base)) return { el, paths, s: base, bad: false };
    if (over(min)) return { el, paths, s: min, bad: true };
    let lo = min, hi = base;
    for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (over(mid)) hi = mid; else lo = mid; }
    over(lo);
    return { el, paths, s: lo, bad: false };
  };

  const groups = new Map();
  for (const el of root.querySelectorAll('[data-fit]')) {
    const r = one(el);
    const g = el.getAttribute('data-fit-group');
    if (g == null) { if (r.bad) r.paths.forEach((p) => warns.add(p)); continue; }
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  const px = (r, s) => { setFit(r.el, s); return parseFloat(getComputedStyle(r.el).fontSize); };
  for (let list of groups.values()) {
    let s = Math.min(...list.map((r) => r.s));
    const wrapMin = Math.max(0, ...list.map((r) => parseFloat(r.el.getAttribute('data-fit-wrap')) || 0));
    if (wrapMin && (list.some((r) => r.bad) || px(list[0], s) < wrapMin - 0.01)) {
      // 1行のままだと小さくなりすぎる行だけを2行に折って、もう一度そろえる
      const added = [];
      for (const r of list) {
        if (!r.bad && px(r, r.s) >= wrapMin - 0.01) continue;
        const br = autoBreak(r.el);
        if (br) added.push(br);
      }
      if (added.length) {
        const again = list.map((r) => one(r.el));
        const s2 = Math.min(...again.map((r) => r.s));
        const nBad = (l) => l.filter((r) => r.bad).length;
        if (nBad(again) < nBad(list) || (nBad(again) === nBad(list) && s2 > s)) { list = again; s = s2; }
        else added.forEach(dropBreak); // 折っても良くならないなら、折らない
      }
    }
    for (const r of list) {
      setFit(r.el, s);
      if (r.bad) r.paths.forEach((p) => warns.add(p));
    }
  }
  return warns;
}

// 小さすぎる文字の項目。型の template.json に "minPx": { "at": 390, "px": 9 } があるとき、
// 画像を幅 at px に縮めた大きさで px を切る文字の項目（"sub" や "buttons.1.title"）の集まりを返す
export function tooSmall(root, tpl, size) {
  const out = new Set();
  const rule = tpl.def.minPx;
  if (!rule) return out;
  const k = (rule.at || 390) / size.w;
  for (const el of root.querySelectorAll('[data-f]')) {
    let min = parseFloat(getComputedStyle(el).fontSize);
    for (const n of el.querySelectorAll('span')) if (n.textContent.trim()) min = Math.min(min, parseFloat(getComputedStyle(n).fontSize));
    if (min * k < rule.px - 0.01) el.getAttribute('data-f').split(' ').filter(Boolean).forEach((p) => out.add(p));
  }
  return out;
}
