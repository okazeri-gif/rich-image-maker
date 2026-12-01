// トンマナ（案件ごとの見た目の決まり）。
// 案件の project.json の "tone" を読み、型が着る「部品の見た目」のCSSを作る。
// 型（templates/）は骨組みだけを持ち、色・文字の飾り・帯・カード・ボタン・札・背景の飾りは、ここが決める。
// 書き方は docs/トンマナの作り方.md。部品の見た目（スタイル）を足すときは、このファイルに足す。

import { stack, FALLBACK } from './fonts.js';

export const DEFAULT_COLORS = { main: '#2b4c9b', accent: '#d1a54f', text: '#1d2333', em: '#2b4c9b' };
// 画面の「色を変える」に並べる順（名前は文字の色のボタン・文言セットの {main:語} にも使う）
export const COLOR_KEYS = [
  ['main', '主役の色'], ['accent', 'アクセント（金の線・フチ）'], ['text', '文字の色'], ['em', '強調の色'],
  ['band', '濃い帯の色'], ['deep', 'いちばん濃い色（下の帯）'], ['badge', '目立たせる札の色'],
];
// ブランドキットの「カラー」に並べる順と、日本語の役割名（gold は6色の並び）
export const KIT_COLORS = [
  ['main', '主役の色', '地・番号の丸・ラベル'], ['band', '濃い帯の色', '上の帯'], ['deep', 'いちばん濃い色', '下の帯・締切の箱・ボタン'],
  ['text', '文字の色', 'カードの中の文字'], ['em', '強調の色', 'カードの中の強調'], ['accent', 'アクセント', '金の線・フチ・マーカー'],
  ['badge', '札の色', '目立たせる札'], ['gold', '金のグラデーション', '金の見出し・ボタンの文字（上から6色）'], ['edge', '金のフチ', '金の文字のまわりの濃いフチ'],
];
// tone を書いていない案件は、これになる（＝4色だけの案件。BIBIの見た目）
export const DEFAULT_TONE = {
  font: { base: 'Noto Sans JP', display: 'Noto Serif JP', hero: 'Noto Sans JP' },
  headline: { ground: 'glow', hero: 'outline' },
  text: 'glow',
  em: 'grad',
  underline: 'brush',
  band: { top: 'line', cap: 'pill', foot: 'edge' },
  card: { style: 'frame', number: 'ring', chip: 'rotate', radius: 20 },
  button: 'gloss',
  badge: 'accent',
  bg: { style: 'tint', ground: ['arcs', 'sparks'], hero: ['rays', 'arcs', 'sparks'], density: 1 },
};
// 選べるスタイル（docs/トンマナの作り方.md の表と同じ）
export const STYLES = {
  'headline.ground': ['glow', 'outline', 'gold3d', 'flat'], 'headline.hero': ['glow', 'outline', 'gold3d', 'flat'],
  text: ['glow', 'outline'], em: ['grad', 'gold', 'flat'], underline: ['brush', 'marker'],
  'band.top': ['line', 'solid'], 'band.cap': ['pill', 'band'], 'band.foot': ['edge', 'solid'],
  'card.style': ['frame', 'soft'], 'card.number': ['ring', 'plain'], 'card.chip': ['rotate', 'solid'],
  button: ['gloss', 'rim'], badge: ['accent', 'seal'], 'bg.style': ['tint', 'split'],
};

const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const toHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
// a に b を pct% まぜた色（CSSの color-mix(in srgb, a, b pct%) と同じ）
export const mixHex = (a, b, pct) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * pct / 100)); };
function luminance(hex) {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
// 「明るい色」＝白い文字を上に置くと読みにくい色（白とのコントラスト比が3未満）。水色・黄色・金など
export const isLight = (hex) => 1.05 / (luminance(hex) + 0.05) < 3;

const pick = (v, list, d) => (list.includes(v) ? v : d);

// project＝一覧（manifest）の案件。over＝画面の「色を変える」や文言セットの colors での上書き
export function resolveTone(project = {}, over = {}) {
  const t = project.tone && typeof project.tone === 'object' ? project.tone : {};
  const D = DEFAULT_TONE;
  const given = { ...(project.colors || {}), ...(t.colors || {}) };
  const set = {};
  for (const [k] of COLOR_KEYS) {
    if (HEX.test(over[k] || '')) set[k] = over[k].toLowerCase();
    else if (HEX.test(given[k] || '')) set[k] = given[k].toLowerCase();
  }
  const base = { ...DEFAULT_COLORS, ...set };
  // 書いていない色は、主役の色・アクセントから作る
  const colors = {
    ...base,
    band: set.band || mixHex(base.main, '#000000', 14),
    deep: set.deep || mixHex(base.main, '#000000', 64),
    badge: set.badge || base.accent,
  };
  const gold = Array.isArray(given.gold) && given.gold.length === 6 && given.gold.every((c) => HEX.test(c)) ? given.gold : null;
  const edge = HEX.test(given.edge || '') ? given.edge : null;
  const g = (o, k, d) => (o && o[k] != null ? o[k] : d);
  const S = STYLES;
  const tone = {
    colors, explicit: set, gold, edge,
    font: { base: g(t.font, 'base', D.font.base), display: g(t.font, 'display', D.font.display), hero: g(t.font, 'hero', g(t.font, 'display', D.font.hero)) },
    headline: { ground: pick(g(t.headline, 'ground'), S['headline.ground'], D.headline.ground), hero: pick(g(t.headline, 'hero'), S['headline.hero'], g(t.headline, 'ground') ? pick(t.headline.ground, S['headline.hero'], D.headline.hero) : D.headline.hero) },
    text: pick(t.text, S.text, D.text),
    em: pick(t.em, S.em, D.em),
    underline: pick(t.underline, S.underline, D.underline),
    band: { top: pick(g(t.band, 'top'), S['band.top'], D.band.top), cap: pick(g(t.band, 'cap'), S['band.cap'], D.band.cap), foot: pick(g(t.band, 'foot'), S['band.foot'], D.band.foot) },
    card: { style: pick(g(t.card, 'style'), S['card.style'], D.card.style), number: pick(g(t.card, 'number'), S['card.number'], D.card.number), chip: pick(g(t.card, 'chip'), S['card.chip'], D.card.chip), radius: Number(g(t.card, 'radius', D.card.radius)) || D.card.radius },
    button: pick(t.button, S.button, D.button),
    badge: pick(t.badge, S.badge, D.badge),
    bg: {
      style: pick(g(t.bg, 'style'), S['bg.style'], D.bg.style),
      ground: Array.isArray(g(t.bg, 'ground')) ? t.bg.ground : D.bg.ground,
      hero: Array.isArray(g(t.bg, 'hero')) ? t.bg.hero : D.bg.hero,
      density: Math.max(0, Math.min(2, Number(g(t.bg, 'density', D.bg.density)))) || 0,
    },
  };
  tone.light = { main: isLight(colors.main), accent: isLight(colors.accent), em: isLight(colors.em), text: isLight(colors.text) };
  return tone;
}

// 案件のトンマナが使うフォント（型の template.json の fonts と合わせて読み込む）
export function toneFonts(tone) {
  const out = {};
  const add = (fam, ws) => { out[fam] = [...new Set([...(out[fam] || []), ...ws])].sort((a, b) => a - b); };
  add(tone.font.base, [500, 700, 900]);
  add(tone.font.display, [700, 900]);
  add(tone.font.hero, [700, 900]);
  // 選んだ書体に無い字は Noto Sans JP で出す（端末ごとに字が変わらないように、必ず読み込む）
  if (Object.keys(out).some((f) => !/^Noto (Sans|Serif) JP$/.test(f))) add(FALLBACK, [500, 700, 900]);
  return out;
}
export function mergeFonts(...maps) {
  const out = {};
  for (const m of maps) for (const [fam, ws] of Object.entries(m || {})) out[fam] = [...new Set([...(out[fam] || []), ...ws])].sort((a, b) => a - b);
  return out;
}

// いちばん外（.ri-root）に付ける変数・クラス・属性
export function toneRoot(tone) {
  const c = tone.colors;
  const dark = tone.light.text ? '#1d2333' : c.text;
  const ex = tone.explicit;
  const fam = (f) => stack(f);
  const vars = {
    '--c-main': c.main, '--c-accent': c.accent, '--c-text': c.text, '--c-em': c.em,
    '--c-on-main': tone.light.main ? dark : '#fff',
    '--c-on-accent': tone.light.accent ? dark : '#fff',
    '--c-on-em': tone.light.em ? dark : '#fff',
    '--c-ink': dark,
    '--c-main-d': 'color-mix(in srgb,var(--c-main),#000 14%)',
    '--c-accent-l': 'color-mix(in srgb,var(--c-accent),#fff 45%)',
    '--c-accent-d': 'color-mix(in srgb,var(--c-accent),#000 16%)',
    '--c-text-2': 'color-mix(in srgb,var(--c-text),#fff 22%)',
    '--c-band': ex.band || 'var(--c-main-d)',
    '--c-deep': ex.deep || 'color-mix(in srgb,var(--c-main),#000 64%)',
    '--c-deep-1': ex.deep ? 'color-mix(in srgb,var(--c-deep),#fff 12%)' : 'color-mix(in srgb,var(--c-main),#000 30%)',
    '--c-deep-3': ex.deep ? 'color-mix(in srgb,var(--c-deep),#000 30%)' : 'color-mix(in srgb,var(--c-main),#000 80%)',
    '--c-badge': ex.badge || 'var(--c-accent)',
    '--t-font': fam(tone.font.base), '--t-font-d': fam(tone.font.display), '--t-font-hero': fam(tone.font.hero),
  };
  const classes = ['main', 'accent', 'em', 'text'].map((k) => `${k}-${tone.light[k] ? 'light' : 'dark'}`);
  const attrs = { 'data-cap': tone.band.cap, 'data-h1': tone.headline.ground, 'data-h1-hero': tone.headline.hero, 'data-bg': tone.bg.style, 'data-card': tone.card.style, 'data-btn': tone.button };
  return { vars, classes, attrs };
}

// ---------- 部品の見た目（CSS） ----------
const M = (a, b, p) => `color-mix(in srgb,${a},${b} ${p}%)`;
const A = (a, p) => `color-mix(in srgb,${a} ${p}%,transparent)`;
const u = (n) => `calc(${n}*var(--u))`;
// 8方向に重ねたフチ（a＝ななめ、b＝上下左右の太さ）
const ring = (a, b, c) => `${u(-a)} ${u(-a)} 0 ${c},${u(a)} ${u(-a)} 0 ${c},${u(-a)} ${u(a)} 0 ${c},${u(a)} ${u(a)} 0 ${c},0 ${u(-b)} 0 ${c},0 ${u(b)} 0 ${c},${u(-b)} 0 0 ${c},${u(b)} 0 0 ${c}`;
const GT = (bg) => `background:${bg};-webkit-background-clip:text;background-clip:text;color:transparent;`;
const C = {
  main: 'var(--c-main)', acc: 'var(--c-accent)', text: 'var(--c-text)', em: 'var(--c-em)', mainD: 'var(--c-main-d)',
  accL: 'var(--c-accent-l)', accD: 'var(--c-accent-d)', band: 'var(--c-band)', deep: 'var(--c-deep)', d1: 'var(--c-deep-1)', d3: 'var(--c-deep-3)',
  badge: 'var(--c-badge)', ink: 'var(--c-ink)', onMain: 'var(--c-on-main)', onAcc: 'var(--c-on-accent)', edge: 'var(--t-edge)',
};
const HALO = `${ring(2, 3, '#fff')},0 0 ${u(14)} #fff,0 0 ${u(22)} rgba(255,255,255,.9)`;
const WHITE_GLOW = `drop-shadow(0 0 ${u(1.5)} #fff) drop-shadow(0 0 ${u(1.5)} #fff) drop-shadow(0 0 ${u(2)} #fff) drop-shadow(0 0 ${u(8)} rgba(255,255,255,.9))`;
const DEEP_GLOW = `drop-shadow(0 0 ${u(1.5)} ${C.d3}) drop-shadow(0 0 ${u(1.5)} ${C.d3}) drop-shadow(0 0 ${u(2)} ${C.d3}) drop-shadow(0 0 ${u(2)} ${C.d3}) drop-shadow(0 ${u(6)} 0 ${A(C.d3, 70)})`;
// 濃いフチ＋下に厚み＋やわらかい影（グラデーションの文字用。text-shadow が効かないので filter で付ける）
const EDGE_3D = `drop-shadow(${u(1.6)} 0 0 ${C.edge}) drop-shadow(${u(-1.6)} 0 0 ${C.edge}) drop-shadow(0 ${u(1.6)} 0 ${C.edge}) drop-shadow(0 ${u(-1.6)} 0 ${C.edge}) drop-shadow(0 ${u(3.5)} 0 var(--t-edge-2)) drop-shadow(0 ${u(7)} ${u(7)} rgba(40,12,0,.38))`;

export function goldStops(tone) {
  if (tone.gold) return tone.gold;
  const a = tone.colors.accent;
  return [mixHex(a, '#ffffff', 75), mixHex(a, '#ffffff', 35), mixHex(a, '#ffffff', 88), mixHex(a, '#ffffff', 8), mixHex(a, '#000000', 14), mixHex(a, '#ffffff', 38)];
}
const goldGrad = (g) => `linear-gradient(180deg,${g[0]} 6%,${g[1]} 30%,${g[2]} 47%,${g[3]} 53%,${g[4]} 76%,${g[5]} 97%)`;
const goldHot = (g) => `linear-gradient(180deg,#fff 6%,${g[0]} 28%,#fff 46%,${g[1]} 53%,${g[3]} 78%,${g[1]} 97%)`;

// 大見出し。where＝'ground'（明るい地の上）か 'hero'（濃い地・見せ場の上）
function headlineCss(tone, where) {
  const style = tone.headline[where];
  const g = goldStops(tone);
  const pre = where === 'hero' ? '.t-hero ' : '';
  const font = where === 'hero' ? 'var(--t-font-hero)' : 'var(--t-font-d)';
  const INK = `${pre}.t-h1 .t-ink,${pre}.t-h1 .t-ink span`;
  const EM = `${pre}.t-h1 .em-t,${pre}.t-h1 .t-ink .em-t`;
  let self = '', ink = 'background:none;color:inherit;', em = '';
  if (style === 'glow') {
    self = `color:${C.text};text-shadow:${HALO};filter:none;`;
  } else if (style === 'outline') {
    self = `color:#fff;text-shadow:${ring(3, 4, C.d3)},0 ${u(9)} 0 ${A(C.d3, 70)},0 ${u(12)} ${u(22)} ${A(C.d3, 80)};filter:none;`;
  } else if (style === 'gold3d') {
    self = `color:${g[1]};text-shadow:none;filter:${EDGE_3D};`;
    ink = GT(goldGrad(g));
  } else {
    self = `color:${where === 'hero' ? '#fff' : C.text};text-shadow:none;filter:none;`;
  }
  // 見出しの中の強調
  if (tone.em === 'flat') em = `background:none;color:${where === 'hero' ? M(C.acc, '#fff', 55) : C.em};`;
  else if (style === 'gold3d' || tone.em === 'gold') em = `${GT(goldHot(g))}text-shadow:none;filter:${style === 'gold3d' ? 'none' : EDGE_3D};`;
  else if (style === 'outline') em = `${GT(`linear-gradient(180deg,#fff 0%,${M(C.acc, '#fff', 84)} 22%,${M(C.acc, '#fff', 50)} 52%,var(--t-em-2) 100%)`)}text-shadow:none;filter:${DEEP_GLOW};`;
  else em = `${GT(`linear-gradient(180deg,${M(C.em, '#fff', 26)} 0%,${C.em} 100%)`)}text-shadow:none;filter:${style === 'glow' ? WHITE_GLOW : 'none'};`;
  return `${pre}.t-h1{font-family:${font};font-weight:900;${self}}\n${INK}{${ink}}\n${EM}{${em}}\n`;
}

export function toneCss(tone) {
  const g = goldStops(tone);
  const css = [];
  const add = (s) => css.push(s);
  const R = `calc(${tone.card.radius}*var(--u))`;
  const split = tone.bg.style === 'split';

  // ---- 変数（型が残りの細かい所で使ってよいもの） ----
  add(`.ri-root{--u:1px;font-family:var(--t-font);
  --t-edge:${tone.edge || M(C.band, '#000', 45)};--t-edge-2:${M('var(--t-edge)', '#000', 35)};
  --t-em-2:${M(C.acc, '#fff', 12)};
  --t-gold-ink:${g[1]};--t-gold-ink-2:${g[0]};
  --t-on:${tone.text === 'glow' ? C.text : '#fff'};--t-card-ink:${C.ink};
  --t-line:${split ? 'rgba(255,255,255,.75)' : M(C.main, '#fff', 28)};
  --t-shade:${split ? M(C.band, '#000', 55) : C.deep};
  --t-hero-edge:${C.acc};
  --t-card-line:${tone.card.style === 'soft' ? M(C.main, '#fff', 62) : M(C.acc, '#fff', 38)};
  --t-card-title:${tone.card.style === 'soft' ? C.ink : C.mainD};
  --t-card-tint:${tone.card.style === 'soft' ? M(C.main, '#fff', 88) : M(C.main, '#fff', 86)};
  --t-btn-ink:${tone.button === 'rim' ? 'var(--t-gold-ink)' : M(C.acc, '#fff', 82)};
  --t-deep-edge:${tone.band.foot === 'solid' ? 'var(--t-gold-ink)' : M(C.acc, '#fff', 50)}}
.ri-root.accent-dark{--t-em-2:${M(C.acc, '#fff', 48)}}
.ri-root.main-light{--t-card-title:${C.ink}${tone.button === 'gloss' ? `;--t-btn-ink:${C.onMain}` : ''}}
[data-f]:has(.ul){isolation:isolate}`);

  // ---- 文字の飾り（どの欄でも同じ。大きさは「その欄の標準の何倍か」） ----
  add(`.b{font-weight:900}
.sz{font-size:calc(1em*var(--k,1));line-height:1.05}
.c,.c span,.t-h1 .t-ink .c,.t-h1 .t-ink .c span,.c .em-t,.t-h1 .c .em-t,.t-h1 .t-ink .c .em-t{color:var(--c)!important;background-image:none!important}
.em-t{color:${C.em}}
.em-light .em-t{color:${C.ink}}
.t-hero .em-t,.t-deep .em-t,.t-foot .em-t,.t-card.hot .em-t{color:${tone.band.foot === 'solid' ? 'var(--t-gold-ink-2)' : M(C.acc, '#fff', 55)}}
.t-body .em-t{font-weight:900${tone.em === 'grad' ? `;background:linear-gradient(180deg,transparent 62%,${C.accL} 62%,${C.accL} 94%,transparent 94%)` : ''}}`);

  // ---- 下線 ----
  if (tone.underline === 'brush') {
    add(`.ul{position:relative;display:inline-block}
.ul::after{content:"";position:absolute;left:-.34em;right:-.34em;bottom:-.09em;height:.33em;border-radius:50%;z-index:-1;
  background:linear-gradient(90deg,transparent 0%,${C.acc} 7%,${M(C.acc, '#fff', 38)} 40%,${M(C.acc, '#fff', 62)} 55%,${M(C.acc, '#fff', 10)} 85%,${M(C.acc, '#000', 3)} 94%,transparent 100%);
  box-shadow:0 2px 4px ${A(M(C.acc, '#000', 35), 35)}}
.ul .ul::after{content:none}`);
  } else {
    add(`.ul{position:relative;display:inline-block}
.ul::after{content:"";position:absolute;left:-.03em;right:-.03em;bottom:.03em;height:.24em;border-radius:.06em;z-index:-1;background:${M(g[1], '#fff', 10)}}
.t-card .ul::after,.t-paper .ul::after{background:${M(g[1], '#fff', 35)}}
.t-on .ul::after{bottom:-.02em;height:.16em;background:#fff}
.t-h1 .ul::after{left:.02em;right:.02em;bottom:.04em;height:.05em;border-radius:.03em;background:linear-gradient(90deg,${A('#fff', 0)} 0%,${g[0]} 6%,#fff 50%,${g[0]} 94%,${A('#fff', 0)} 100%);box-shadow:0 ${u(1.5)} ${u(2)} ${A(C.edge, 45)}}
.ul .ul::after{content:none}`);
  }

  // ---- 大見出し・地の上の文字 ----
  add(headlineCss(tone, 'ground'));
  add(headlineCss(tone, 'hero'));
  if (tone.text === 'glow') {
    add(`.t-on{color:${C.text};text-shadow:${HALO}}
.t-hero .t-on{color:#fff;text-shadow:${ring(2, 3, C.d3)}}`);
  } else {
    add(`.t-on{color:#fff;text-shadow:${ring(2, 3, C.edge)},0 ${u(5)} ${u(8)} rgba(60,15,0,.35)}
.t-on .em-t{color:${g[0]}}`);
  }

  // ---- 地（明るい地・見せ場の濃い地・白い地） ----
  if (!split) {
    add(`.t-ground{background:
  radial-gradient(circle at 14% 6%,rgba(255,255,255,.95) 0,rgba(255,255,255,0) 30%),
  radial-gradient(circle at 92% 16%,${M(C.acc, '#fff', 62)} 0,rgba(255,255,255,0) 28%),
  radial-gradient(circle at 6% 96%,${M(C.acc, '#fff', 70)} 0,rgba(255,255,255,0) 26%),
  linear-gradient(168deg,${M(C.main, '#fff', 60)} 0%,${M(C.main, '#fff', 88)} 38%,${M(C.main, '#fff', 66)} 100%)}
.t-hero{background:radial-gradient(ellipse at 50% var(--hero-y,52%),${M(C.main, '#fff', 16)} 0%,${C.main} 26%,${C.d1} 58%,${C.deep} 100%);color:#fff}
.main-light .t-hero{background:radial-gradient(ellipse at 50% var(--hero-y,52%),${M(C.main, '#000', 14)} 0%,${C.d1} 40%,${C.deep} 100%)}
.t-paper{background:linear-gradient(180deg,#fff 0%,${M(C.main, '#fff', 90)} 100%)}`);
  } else {
    // 主役の色と白。左上が主役の色、右下へ白く抜ける
    // 右の中ほど〜右下が白く抜け、左と左下に主役の色が濃く残る。上にうすい光
    add(`.t-ground{background:
  radial-gradient(ellipse 34% 20% at 50% 15%,rgba(255,255,255,.3) 0%,rgba(255,255,255,0) 100%),
  radial-gradient(ellipse 62% 58% at 104% 48%,#fff 0%,rgba(255,255,255,.95) 34%,rgba(255,255,255,.55) 62%,rgba(255,255,255,0) 100%),
  radial-gradient(ellipse 80% 46% at 96% 100%,#fff 0%,rgba(255,255,255,.9) 30%,rgba(255,255,255,0) 100%),
  radial-gradient(ellipse 46% 40% at 0% 78%,${M(C.main, C.band, 26)} 0%,${A(C.main, 0)} 100%),
  linear-gradient(112deg,${M(C.main, C.band, 10)} 0%,${C.main} 30%,${M(C.main, '#fff', 20)} 58%,${M(C.main, '#fff', 62)} 100%)}
.t-hero{background:
  radial-gradient(ellipse at 50% var(--hero-y,52%),${M(C.main, '#fff', 30)} 0%,rgba(255,255,255,0) 58%),
  linear-gradient(118deg,${C.main} 0%,${M(C.main, '#fff', 6)} 55%,${M(C.main, '#fff', 30)} 100%);color:#fff}
.t-paper{background:linear-gradient(180deg,${M(C.main, '#fff', 72)} 0%,${M(C.main, '#fff', 86)} 100%)}`);
  }
  // 背景の飾り（中身は fxHtml が描く）
  add(`.t-fx{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.t-fx svg{position:absolute;inset:0;width:100%;height:100%}
.t-fx.rays{background:repeating-conic-gradient(from 0deg at var(--fx-x,50%) var(--fx-y,54%),rgba(255,255,255,.075) 0deg 4deg,rgba(255,255,255,0) 4deg 11deg)}
.t-fx .arc{fill:none;stroke:${C.acc};stroke-width:2.5;opacity:.75}
.t-fx .arc.thin{stroke-width:1.2;opacity:.6}
.t-hero .t-fx .arc{stroke:${M(C.acc, '#fff', 50)};opacity:.6}
.t-hero .t-fx .arc.thin{opacity:.45}
.t-fx .spark{fill:#fff;filter:drop-shadow(0 0 6px #fff)}
.t-hero .t-fx .spark{filter:none}
.t-fx .glint{fill:#fff;filter:drop-shadow(0 0 5px #fff) drop-shadow(0 0 10px ${g[0]})}
.t-fx .cf1{fill:${g[1]}}.t-fx .cf2{fill:${g[3]}}.t-fx .cf3{fill:#fff}.t-fx .cf4{fill:${C.badge}}
.t-fx .cs1{fill:none;stroke:${g[1]};stroke-linecap:round}.t-fx .cs2{fill:none;stroke:#fff;stroke-linecap:round}.t-fx .cs3{fill:none;stroke:${g[3]};stroke-linecap:round}`);

  // ---- 帯（上の帯・小見出しの札・下の帯・濃い箱） ----
  if (tone.band.top === 'line') {
    add(`.t-band{background:linear-gradient(180deg,${M(C.main, '#fff', 16)},${C.mainD});border-bottom:${u(5)} solid ${C.acc};
  box-shadow:0 ${u(2)} 0 #fff,0 ${u(10)} ${u(20)} ${A(C.mainD, 28)};color:${C.onMain};text-shadow:0 ${u(2)} ${u(3)} ${A(C.mainD, 70)}}
.main-light .t-band{text-shadow:none}
.t-hero .t-band{background:linear-gradient(180deg,${M(C.acc, '#fff', 84)} 0%,${M(C.acc, '#fff', 50)} 46%,${C.acc} 100%);border-bottom:0;
  box-shadow:0 ${u(3)} 0 rgba(255,255,255,.9),0 ${u(8)} ${u(16)} ${A(C.d3, 55)};color:${C.d3};text-shadow:none}
.accent-dark .t-hero .t-band{color:#fff}`);
  } else {
    add(`.t-band{background:linear-gradient(180deg,${M(C.band, '#fff', 7)},${C.band});color:#fff;box-shadow:0 ${u(4)} ${u(10)} rgba(70,20,0,.28)}`);
  }
  if (tone.band.cap === 'pill') {
    add(`.t-cap{border-radius:999px;color:${C.onMain};background:linear-gradient(180deg,${M(C.main, '#fff', 18)},${C.mainD});
  box-shadow:0 0 0 ${u(3)} #fff,0 0 0 ${u(5)} ${C.acc},0 ${u(8)} ${u(16)} ${A(C.mainD, 30)}}
.t-hero .t-cap{background:linear-gradient(180deg,${M(C.acc, '#fff', 80)},${M(C.acc, '#fff', 55)});color:${C.ink};box-shadow:0 ${u(4)} ${u(10)} ${A(C.deep, 45)}}`);
  } else {
    add(`.t-capwrap{background:linear-gradient(180deg,${M(C.band, '#fff', 7)},${C.band});box-shadow:0 ${u(4)} ${u(10)} rgba(70,20,0,.28)}
.t-cap{color:#fff}`);
  }
  if (tone.band.foot === 'edge') {
    add(`.t-foot{background:linear-gradient(180deg,${A(C.d3, 90)},${C.d3});border-top:${u(4)} solid ${M(C.acc, '#fff', 50)};color:#fff}
.t-foot .num{color:${M(C.acc, '#fff', 50)}}
.t-deep{background:linear-gradient(180deg,${C.d1},${C.deep});box-shadow:0 ${u(6)} ${u(14)} ${A(C.deep, 28)};color:#fff}
.t-deep .num{color:${M(C.acc, '#fff', 55)}}`);
  } else {
    add(`.t-foot{background:linear-gradient(180deg,${C.d1},${C.deep});color:var(--t-gold-ink)}
.t-foot .num{color:var(--t-gold-ink-2)}
.t-deep{background:linear-gradient(180deg,${C.d1},${C.deep});box-shadow:0 ${u(6)} ${u(14)} ${A(C.d3, 30)};color:var(--t-gold-ink)}
.t-deep .num{color:var(--t-gold-ink-2)}`);
  }

  // ---- カード・番号の丸・ラベル・マーカー ----
  if (tone.card.style === 'frame') {
    add(`.t-card{background:linear-gradient(180deg,#fff 0%,#fff 70%,${M(C.acc, '#fff', 92)} 100%);border:${u(2.5)} solid ${C.acc};border-radius:${R};
  box-shadow:0 ${u(16)} ${u(34)} ${A(C.mainD, 24)}}
.t-card.inner::before{content:"";position:absolute;inset:${u(8)};border-radius:calc(${R} - ${u(6)});border:${u(1.2)} solid ${M(C.acc, '#fff', 20)};pointer-events:none}
.t-card-head{background:linear-gradient(180deg,${M(C.main, '#fff', 14)},${C.mainD});color:${C.onMain}}
.t-card.hot{background:linear-gradient(170deg,${M(C.main, '#fff', 16)} 0%,${C.main} 46%,${C.mainD} 100%);border-color:${M(C.acc, '#fff', 50)};--t-card-ink:${C.onMain};--t-card-title:${C.onMain}}
.t-mark{background:linear-gradient(180deg,transparent 0,transparent 66%,${C.accL} 66%,${C.accL} 94%,transparent 94%)}`);
  } else {
    add(`.t-card{background:#fff;border:0 solid transparent;border-radius:${R};box-shadow:0 ${u(8)} ${u(20)} rgba(110,45,0,.24),0 0 0 ${u(1)} rgba(110,45,0,.05)}
.t-card-head{background:linear-gradient(180deg,${M(C.main, '#fff', 10)},${C.main});color:#fff}
.t-card.hot{background:linear-gradient(170deg,${M(C.main, '#fff', 18)} 0%,${C.main} 50%,${M(C.main, C.band, 55)} 100%);box-shadow:inset 0 0 0 ${u(3)} ${g[1]},0 ${u(8)} ${u(20)} rgba(110,45,0,.3);--t-card-ink:#fff;--t-card-title:#fff}
.t-mark{background:linear-gradient(180deg,transparent 0,transparent 64%,${M(g[1], '#fff', 45)} 64%,${M(g[1], '#fff', 45)} 94%,transparent 94%)}`);
  }
  add(`.t-card.hot .t-mark{background:none;box-shadow:inset 0 ${u(-3)} 0 ${tone.card.style === 'soft' ? g[1] : M(C.acc, '#fff', 50)}}`);
  if (tone.card.number === 'ring') {
    add(`.t-no{border-radius:50%;background:linear-gradient(160deg,${M(C.main, '#fff', 24)},${C.mainD});color:${C.onMain};
  box-shadow:0 0 0 ${u(4)} #fff,0 0 0 ${u(6)} ${C.acc},0 ${u(8)} ${u(14)} ${A(C.mainD, 34)}}`);
  } else {
    add(`.t-no{border-radius:50%;background:linear-gradient(180deg,${M(C.main, '#fff', 10)},${C.main});color:#fff;
  box-shadow:0 0 0 ${u(4)} #fff,0 ${u(6)} ${u(12)} rgba(110,45,0,.3)}`);
  }
  add(`.t-chip{background:${C.main};color:${tone.card.chip === 'rotate' ? C.onMain : '#fff'}}`);
  if (tone.card.chip === 'rotate') {
    // ラベルの色は行ごとに自動で回す
    add(`[data-i="1"]>* .t-chip,[data-i="4"]>* .t-chip,[data-i="1"]>.t-chip,[data-i="4"]>.t-chip{background:${C.accD};color:${C.onAcc}}
[data-i="2"]>* .t-chip,[data-i="5"]>* .t-chip,[data-i="2"]>.t-chip,[data-i="5"]>.t-chip{background:${M(C.text, '#fff', 12)};color:#fff}
.text-light [data-i="2"]>* .t-chip,.text-light [data-i="5"]>* .t-chip{background:${C.em};color:var(--c-on-em)}`);
  }

  // ---- ボタン・矢印 ----
  if (tone.button === 'gloss') {
    add(`.t-btn{background:linear-gradient(180deg,${M(C.main, '#fff', 42)} 0%,${M(C.main, '#fff', 14)} 38%,${M(C.main, '#000', 5)} 100%);
  box-shadow:0 ${u(12)} ${u(26)} ${A(M(C.main, '#000', 12), 42)},0 0 0 ${u(3)} rgba(255,255,255,.75)}
.t-btn::before{content:"";position:absolute;inset:${u(9)};border-radius:999px;border:${u(2.5)} solid rgba(255,255,255,.75);pointer-events:none}
.t-btn-label{font-family:var(--t-font-d);font-weight:900;${GT(`linear-gradient(180deg,${M(C.acc, '#fff', 82)},${M(C.acc, '#fff', 30)})`)}
  filter:drop-shadow(0 ${u(2)} ${u(2)} ${A(M(C.main, '#000', 30), 40)})}
.main-light .t-btn-label{background:none;color:${C.onMain};filter:none}
.t-btn .t-arrow{background:#fff;color:${M(C.main, '#000', 3)};box-shadow:0 ${u(2)} ${u(6)} ${A(M(C.main, '#000', 30), 30)}}
.main-light .t-btn .t-arrow{color:${C.onMain}}`);
  } else {
    // いちばん濃い色の地に、金のフチと金の文字
    add(`.t-btn{background:linear-gradient(180deg,${M(C.deep, '#fff', 22)} 0%,${C.deep} 46%,${C.d3} 100%);
  box-shadow:0 0 0 ${u(4)} ${g[1]},0 0 0 ${u(5.5)} ${g[4]},0 ${u(12)} ${u(22)} rgba(20,25,50,.42)}
.t-btn::before{content:"";position:absolute;inset:${u(6)};border-radius:999px;border:${u(1.5)} solid ${A(g[0], 55)};pointer-events:none}
.t-btn-label{font-family:var(--t-font-d);font-weight:900;${GT(goldGrad(g))}filter:drop-shadow(0 ${u(2)} ${u(1)} rgba(0,0,0,.45))}
.t-btn .t-arrow{background:linear-gradient(180deg,${g[0]},${g[3]});color:${C.deep};box-shadow:0 ${u(2)} ${u(5)} rgba(0,0,0,.35)}`);
  }
  add(`.t-arrow{border-radius:50%;background:linear-gradient(160deg,${M(C.main, '#fff', 22)},${tone.card.style === 'soft' ? C.main : C.mainD});color:${tone.card.style === 'soft' ? '#fff' : C.onMain};box-shadow:0 ${u(4)} ${u(8)} ${A(C.d1, 32)}}
.t-card.hot .t-arrow{background:#fff;color:${C.mainD}}
.main-light .t-card.hot .t-arrow{color:${C.onMain}}`);

  // ---- 札（ボタンの上の小さな札・目立たせる札・リボン） ----
  if (tone.badge === 'accent') {
    add(`.t-pill{background:#fff;color:${M(C.main, '#000', 3)};box-shadow:0 ${u(3)} ${u(8)} ${A(M(C.main, '#000', 12), 28)}}
.main-light .t-pill{color:${C.onMain}}
.t-badge{background:linear-gradient(160deg,${M(C.acc, '#fff', 55)},${C.acc});color:${C.onAcc}}
.t-badge.soft{background:linear-gradient(180deg,${M(C.acc, '#fff', 80)},${M(C.acc, '#fff', 55)});color:${C.ink}}`);
  } else {
    // 赤い札に金のフチ
    add(`.t-pill{background:linear-gradient(180deg,${M(C.badge, '#fff', 14)},${C.badge});color:#fff;box-shadow:0 0 0 ${u(2.5)} ${g[1]},0 ${u(4)} ${u(8)} rgba(70,0,0,.3)}
.t-badge,.t-badge.soft{background:radial-gradient(circle at 34% 22%,${M(C.badge, '#fff', 20)} 0%,${C.badge} 55%,${M(C.badge, '#000', 22)} 100%);color:#fff;
  box-shadow:inset 0 0 0 ${u(2.5)} ${g[1]}}
.t-badge.round{border-radius:50%;box-shadow:inset 0 0 0 ${u(3)} ${g[1]},inset 0 0 0 ${u(4.5)} ${M(C.badge, '#000', 30)},0 ${u(6)} ${u(12)} rgba(70,0,0,.35)}`);
  }
  return css.join('\n');
}

// ---------- 背景の飾り（光の筋・線・星・紙ふぶき・小さな光） ----------
function rng(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const star = (x, y, r) => {
  const q = r * 0.25, f = (n) => Math.round(n * 10) / 10;
  return `M${f(x)} ${f(y - r)}L${f(x + q)} ${f(y - q)}L${f(x + r)} ${f(y)}L${f(x + q)} ${f(y + q)}L${f(x)} ${f(y + r)}L${f(x - q)} ${f(y + q)}L${f(x - r)} ${f(y)}L${f(x - q)} ${f(y - q)}Z`;
};
// kinds＝['rays','arcs','sparks','confetti','glints'] のうち描くもの。w・h＝その場所の大きさ（px）
export function fxHtml(tone, where, w, h, seed) {
  const kinds = where === 'hero' ? tone.bg.hero : tone.bg.ground;
  const dens = tone.bg.density;
  if (!kinds.length || !dens) return { html: '', rays: false };
  const rnd = rng(`${seed}/${where}/${w}x${h}`);
  const k = Math.sqrt((w * h) / (1040 * 1040)); // 大きさの目安（1040×1040で1）
  const f = (n) => Math.round(n * 10) / 10;
  let out = '';
  if (kinds.includes('arcs')) {
    const y = (p) => f(h * p);
    out += `<path class="arc" d="M-40 ${y(0.93)} C${f(w * 0.29)} ${y(0.86)},${f(w * 0.67)} ${y(1.0)},${w + 40} ${y(0.885)}"/>`
      + `<path class="arc thin" d="M-40 ${y(0.955)} C${f(w * 0.31)} ${y(0.89)},${f(w * 0.69)} ${y(1.02)},${w + 40} ${y(0.91)}"/>`
      + `<path class="arc thin" d="M${f(w * 0.6)} -20 C${f(w * 0.73)} ${f(Math.min(h * 0.07, 90))},${f(w * 0.885)} ${f(Math.min(h * 0.09, 110))},${w + 40} ${f(Math.min(h * 0.03, 40))}"/>`;
  }
  if (kinds.includes('sparks')) {
    const spots = [[0.08, 0.12, 20], [0.925, 0.2, 15], [0.94, 0.07, 11], [0.05, 0.27, 11]];
    const d = spots.slice(0, Math.max(1, Math.round(spots.length * dens))).map(([px, py, r]) => star(w * px, Math.min(h * py, h - 30), r * Math.max(0.8, k))).join('');
    out += `<path class="spark" d="${d}"/>`;
  }
  if (kinds.includes('confetti')) {
    // 紙ふぶき：上と左右のふちに寄せて、小さな紙きれとリボンを散らす（カードや帯の後ろに隠れる分は見えない）
    const n = Math.round(46 * dens * Math.max(0.6, k));
    for (let i = 0; i < n; i++) {
      const side = rnd();
      let x, y;
      if (side < 0.3) { x = rnd() * 0.17; y = rnd() ** 1.4; } else if (side < 0.6) { x = 1 - rnd() * 0.17; y = rnd() ** 1.4; } else { x = rnd(); y = rnd() * rnd() * 0.42; }
      x *= w; y *= h;
      const rot = Math.round(rnd() * 360);
      const s = (0.7 + rnd() * 0.9) * Math.max(0.8, k);
      const kind = rnd();
      if (kind < 0.62) {
        const cw = f(15 * s), ch = f(7 * s);
        out += `<rect class="cf${1 + Math.floor(rnd() * (rnd() < 0.12 ? 4 : 3))}" x="${f(x)}" y="${f(y)}" width="${cw}" height="${ch}" rx="${f(1.2 * s)}" transform="rotate(${rot} ${f(x)} ${f(y)})"/>`;
      } else {
        const l = 22 * s;
        out += `<path class="cs${1 + Math.floor(rnd() * 3)}" stroke-width="${f(4.5 * s)}" d="M${f(x)} ${f(y)} q${f(l * 0.3)} ${f(-l * 0.5)} ${f(l * 0.6)} 0 t${f(l * 0.6)} 0" transform="rotate(${rot} ${f(x)} ${f(y)})"/>`;
      }
    }
  }
  if (kinds.includes('glints')) {
    const n = Math.round(10 * dens * Math.max(0.7, k));
    let d = '';
    for (let i = 0; i < n; i++) {
      const left = rnd() < 0.5;
      const x = (left ? rnd() * 0.2 : 1 - rnd() * 0.2) * w, y = (0.06 + rnd() * 0.88) * h;
      d += star(x, y, (5 + rnd() * 9) * Math.max(0.8, k));
    }
    out += `<path class="glint" d="${d}"/>`;
  }
  return { html: out ? `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${out}</svg>` : '', rays: kinds.includes('rays') };
}
