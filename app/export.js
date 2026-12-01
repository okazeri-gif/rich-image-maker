// プレビューと同じ見た目を、実寸のPNG・JPEGにする。
// 型のHTML・CSS・画像・使っている文字ぶんのフォントを1枚のSVGに詰めて、キャンバスに描く。

import { BASE_CSS } from './engine.js';
import { dataUrlFor } from './images.js';

const fontData = new Map();

function parseRange(s) {
  return s.split(',').map((t) => t.trim().replace(/^U\+/i, '')).filter(Boolean).map((t) => {
    if (t.includes('?')) return [parseInt(t.replace(/\?/g, '0'), 16), parseInt(t.replace(/\?/g, 'F'), 16)];
    const [a, b] = t.split('-');
    return [parseInt(a, 16), parseInt(b || a, 16)];
  });
}

function parseFaces(css) {
  const faces = [];
  for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const b = m[1];
    const family = (/font-family:\s*['"]?([^;'"]+)['"]?/.exec(b) || [])[1];
    const url = (/url\(\s*['"]?([^)'"]+)['"]?\s*\)/.exec(b) || [])[1];
    const format = (/format\(\s*['"]?([^)'"]+)['"]?\s*\)/.exec(b) || [])[1] || 'woff2';
    if (!family || !url) continue;
    const ws = ((/font-weight:\s*([^;]+)/.exec(b) || [])[1] || '400').trim().split(/\s+/).map(Number);
    const ur = (/unicode-range:\s*([^;]+)/.exec(b) || [])[1];
    faces.push({
      family: family.trim(), url, format, wlo: ws[0], whi: ws[1] || ws[0],
      style: ((/font-style:\s*([^;]+)/.exec(b) || [])[1] || 'normal').trim(),
      ranges: ur ? parseRange(ur) : [[0, 0x10ffff]], rangeText: ur,
    });
  }
  return faces;
}

// 画面で実際に使われている「フォント名｜太さ」ごとの文字を集める
function usedGlyphs(root) {
  const map = new Map();
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n.nodeValue;
    if (!t || !t.trim()) continue;
    const cs = getComputedStyle(n.parentElement);
    const fams = cs.fontFamily.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, ''));
    const w = parseInt(cs.fontWeight, 10) || 400;
    for (const fam of fams) {
      const k = `${fam}|${w}`;
      if (!map.has(k)) map.set(k, new Set());
      const set = map.get(k);
      for (const ch of t) set.add(ch.codePointAt(0));
    }
  }
  return map;
}

function nearest(ws, w) {
  return ws.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), ws[0]);
}

async function fetchData(url) {
  if (!fontData.has(url)) {
    fontData.set(url, fetch(url).then((r) => r.blob()).then((b) => new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsDataURL(b);
    })));
  }
  return fontData.get(url);
}

export async function buildFontCss(root, fontCss) {
  const faces = parseFaces(fontCss || '');
  if (!faces.length) return '';
  const used = usedGlyphs(root);
  const hits = (f, cps) => { for (const cp of cps) if (f.ranges.some(([a, b]) => cp >= a && cp <= b)) return true; return false; };
  const pick = new Map();
  for (const fam of new Set(faces.map((f) => f.family))) {
    const ff = faces.filter((f) => f.family === fam);
    const weights = [...new Set(ff.map((f) => f.wlo))].sort((a, b) => a - b);
    // 太さがちがっても同じファイルを指す＝可変フォント。
    // この場合は全部を「最小〜最大」の同じ太さの幅で宣言する。
    // （宣言の太さがファイルごとにバラバラだと、ブラウザが別々のフォントとみなし、一部の字が代わりのフォントに落ちる）
    const variable = new Set(ff.map((f) => f.url)).size < ff.length;
    for (const [k, cps] of used) {
      const [uf, wStr] = k.split('|');
      if (uf !== fam) continue;
      if (variable) {
        for (const f of ff) {
          if (!hits(f, cps)) continue;
          pick.set(`${fam}|${f.url}`, { ...f, w: `${weights[0]} ${Math.max(...ff.map((x) => x.whi))}` });
        }
      } else {
        const w = Number(wStr);
        let cand = ff.filter((f) => f.wlo <= w && w <= f.whi);
        if (!cand.length) { const tw = nearest(weights, w); cand = ff.filter((f) => f.wlo === tw); }
        for (const f of cand) {
          if (hits(f, cps)) pick.set(`${fam}|${f.url}`, { ...f, w: f.wlo === f.whi ? `${f.wlo}` : `${f.wlo} ${f.whi}` });
        }
      }
    }
  }
  const out = await Promise.all([...pick.values()].map(async (f) => {
    const data = await fetchData(f.url);
    return `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.w};src:url(${data}) format("${f.format}");${f.rangeText ? `unicode-range:${f.rangeText};` : ''}}`;
  }));
  return out.join('\n');
}

async function inlineImages(clone) {
  const els = [...clone.querySelectorAll('[data-u]')];
  await Promise.all(els.map(async (el) => {
    const data = await dataUrlFor(el.getAttribute('data-u'));
    el.removeAttribute('data-u');
    if (el.tagName === 'IMG') el.setAttribute('src', data);
    else el.style.backgroundImage = `url("${data}")`;
  }));
}

// css＝トンマナのCSS＋型のCSS（画面のプレビューと同じもの）
export async function buildSvg(root, css, size, fontCss) {
  const clone = root.cloneNode(true);
  const [embedded] = await Promise.all([buildFontCss(root, fontCss), inlineImages(clone)]);
  const wrap = document.createElement('div');
  const style = document.createElement('style');
  style.textContent = `${embedded}\n${BASE_CSS}\n${css}`;
  wrap.append(style, clone);
  const xhtml = new XMLSerializer().serializeToString(wrap);
  const { w, h } = size;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject></svg>`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 実寸のキャンバスに描く（PNG・JPEGのもと）
export async function exportCanvas(root, css, size, fontCss) {
  const svg = await buildSvg(root, css, size, fontCss);
  // blob: のURLだとChromeでキャンバスが「汚染」あつかいになり書き出せないので、data: のURLで渡す
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  {
    const cv = document.createElement('canvas');
    cv.width = size.w; cv.height = size.h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('画像にできませんでした')); img.src = url; });
    if (img.decode) await img.decode().catch(() => {});
    // SVGの中のフォント・画像は、読み込み完了の合図のあとに遅れて届くことがある。
    // 少し待っては描き直し、3回つづけて同じ絵になったら出来上がりとする（最長6秒）。
    const sig = () => {
      const d = cx.getImageData(0, 0, size.w, size.h).data;
      let h = 0;
      for (let i = 0; i < d.length; i += 4) h = (Math.imul(h, 31) + d[i] + (d[i + 1] << 8) + (d[i + 2] << 16)) | 0;
      return h;
    };
    let last = null, same = 0;
    const t0 = performance.now();
    while ((same < 3 || performance.now() - t0 < 500) && performance.now() - t0 < 6000) {
      await sleep(90);
      cx.clearRect(0, 0, size.w, size.h);
      cx.drawImage(img, 0, 0, size.w, size.h);
      const s = sig();
      same = s === last ? same + 1 : 0;
      last = s;
    }
    return cv;
  }
}

const toBlob = (cv, type, q) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('画像にできませんでした'))), type, q));

export async function exportPng(root, css, size, fontCss) {
  return toBlob(await exportCanvas(root, css, size, fontCss), 'image/png');
}

// JPEGにする。ふだんは画質90（見た目はPNGと見分けがつかず、重さは数分の1）。
// maxBytes（型の template.json の "maxBytes"）があれば、その重さに収まるまで画質を下げる。
// 戻り値：{ blob, quality（1〜100）, fits（上限に収まったか。上限が無ければ true） }
export const JPEG_QUALITY = 0.9;
export async function exportJpeg(root, css, size, fontCss, { maxBytes = 0 } = {}) {
  const src = await exportCanvas(root, css, size, fontCss);
  // JPEGは透明を持てないので、白の上に描き直す
  const cv = document.createElement('canvas');
  cv.width = size.w; cv.height = size.h;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#fff';
  cx.fillRect(0, 0, size.w, size.h);
  cx.drawImage(src, 0, 0);
  let q = JPEG_QUALITY;
  let blob = await toBlob(cv, 'image/jpeg', q);
  while (maxBytes && blob.size > maxBytes && q > 0.4) {
    q = Math.round((q - 0.04) * 100) / 100;
    blob = await toBlob(cv, 'image/jpeg', q);
  }
  return { blob, quality: Math.round(q * 100), fits: !maxBytes || blob.size <= maxBytes };
}
