// 素材の画像を読み込む。人物・飾りは、背景が緑なら自動で透明にして、余白を切り落とす。

const MAX_SIDE = 2000;
const cache = new Map();

// 画像のふち（外側2%）を見て、緑の背景かどうかと、その緑の色を返す
function detectGreen(d, w, h) {
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  let n = 0, g = 0, sr = 0, sg = 0, sb = 0;
  const step = 3;
  for (let y = 0; y < h; y += step) {
    const edgeRow = y < ring || y >= h - ring;
    for (let x = 0; x < w; x += (edgeRow ? step : 1)) {
      if (!edgeRow && x >= ring && x < w - ring) { x = w - ring - 1; continue; }
      const i = (y * w + x) * 4;
      n++;
      if (d[i + 3] < 250) continue;
      const R = d[i], G = d[i + 1], B = d[i + 2];
      if (G > 90 && G > R * 1.35 && G > B * 1.35) { g++; sr += R; sg += G; sb += B; }
    }
  }
  if (!n || g / n < 0.3) return null;
  return [sr / g, sg / g, sb / g];
}

// 緑を抜く（透明にする）＋緑かぶりを取る（デスピル）
function keyOut(d, w, h, key) {
  const [kr, kg, kb] = key;
  const kd = Math.max(40, kg - Math.max(kr, kb));
  const LO = 0.22, HI = 0.68;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const m = r > b ? r : b;
    const t = (g - m) / kd;
    if (t <= 0) continue;
    let a = t <= LO ? 1 : t >= HI ? 0 : 1 - (t - LO) / (HI - LO);
    if (a <= 0) { d[i + 3] = 0; continue; }
    if (a < 1) {
      // ふちの画素：混ざった緑を引いて、元の色を取り戻す
      const k = 1 - a;
      r = (r - k * kr) / a; g = (g - k * kg) / a; b = (b - k * kb) / a;
      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;
      const lo = r < b ? r : b;
      if (g < lo) g = lo; // 引きすぎて赤紫になるのを防ぐ
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = Math.round(a * 255);
  }
  despill(d, w, h, key, kd);
  // 1画素ぶん内側へ寄せる（残った細い縁を消す）：まわりの最小と平均する
  const al = new Uint8Array(w * h);
  for (let p = 0, i = 3; p < al.length; p++, i += 4) al[p] = d[i];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = al[p];
      if (a === 0) continue;
      let mn = a;
      if (al[p - 1] < mn) mn = al[p - 1];
      if (al[p + 1] < mn) mn = al[p + 1];
      if (al[p - w] < mn) mn = al[p - w];
      if (al[p + w] < mn) mn = al[p + w];
      if (al[p - w - 1] < mn) mn = al[p - w - 1];
      if (al[p - w + 1] < mn) mn = al[p - w + 1];
      if (al[p + w - 1] < mn) mn = al[p + w - 1];
      if (al[p + w + 1] < mn) mn = al[p + w + 1];
      if (mn < a) d[p * 4 + 3] = (a + mn * 3) / 4;
    }
  }
}

// デスピル（緑かぶりの除去）。内側は「緑を赤・青の強い方まで」に抑えるだけ。
// 輪郭の近くは「赤と青の平均まで」に強く抑える（茶色い髪のふちがオリーブ色に残るのを消す）。
function despill(d, w, h, key, kd) {
  const kr = key[0], kb = key[2];
  const n = w * h;
  const R = Math.max(3, Math.round(Math.max(w, h) / 260));
  const a0 = new Float32Array(n), tmp = new Float32Array(n);
  for (let p = 0; p < n; p++) a0[p] = d[p * 4 + 3] / 255;
  const win = 2 * R + 1;
  for (let y = 0; y < h; y++) { // 横にぼかす
    let sum = 0; const row = y * w;
    for (let x = -R; x <= R; x++) sum += x < 0 || x >= w ? 0 : a0[row + x];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      const out = x - R, inn = x + R + 1;
      sum += (inn < w ? a0[row + inn] : 0) - (out >= 0 ? a0[row + out] : 0);
    }
  }
  for (let x = 0; x < w; x++) { // 縦にぼかす → 輪郭からの近さ
    let sum = 0;
    for (let y = -R; y <= R; y++) sum += y < 0 || y >= h ? 0 : tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const p = y * w + x, i = p * 4;
      const blur = sum / win;
      const out = y - R, inn = y + R + 1;
      sum += (inn < h ? tmp[inn * w + x] : 0) - (out >= 0 ? tmp[out * w + x] : 0);
      if (d[i + 3] === 0) continue;
      let e = (1 - blur) * 2.4; e = e < 0 ? 0 : e > 1 ? 1 : e;
      if (d[i + 3] < 255) e = 1;
      let r = d[i], b = d[i + 2];
      const g = d[i + 1];
      if (d[i + 3] === 255 && e > 0) {
        // 輪郭の不透明な画素にも緑が少し混ざって暗くなっている。その分を引いて明るさを戻す
        const t = (g - (r > b ? r : b)) / kd;
        if (t > 0) {
          const k = (t > 0.45 ? 0.45 : t) * e;
          r = (r - k * kr) / (1 - k); b = (b - k * kb) / (1 - k);
          d[i] = r = r > 255 ? 255 : r < 0 ? 0 : r; d[i + 2] = b = b > 255 ? 255 : b < 0 ? 0 : b;
        }
      }
      const mx = r > b ? r : b, avg = (r + b) / 2;
      const lim = mx + (avg - mx) * e;
      if (g > lim) d[i + 1] = lim;
    }
  }
}

function alphaBox(d, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const toDataUrl = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(fr.result);
  fr.onerror = rej;
  fr.readAsDataURL(blob);
});

async function prepare(blob, kind) {
  let out = blob;
  let keyed = false;
  if (kind !== 'bg') {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0, w, h);
    bmp.close && bmp.close();
    const id = cx.getImageData(0, 0, w, h);
    const key = detectGreen(id.data, w, h);
    if (key) { keyOut(id.data, w, h, key); keyed = true; cx.putImageData(id, 0, 0); }
    const box = alphaBox(id.data, w, h);
    const trimmed = box && (box.w < w - 2 || box.h < h - 2);
    if (keyed || trimmed) {
      const b = trimmed ? box : { x: 0, y: 0, w, h };
      const c2 = document.createElement('canvas');
      c2.width = b.w; c2.height = b.h;
      c2.getContext('2d').drawImage(cv, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
      out = await new Promise((r) => c2.toBlob(r, 'image/png'));
    }
  }
  const url = URL.createObjectURL(out);
  let dataP = null;
  return { url, keyed, dataUrl: () => (dataP || (dataP = toDataUrl(out))) };
}

// key：同じ画像を二度処理しないための名前。src：URL か File
export function loadImage(key, src, kind) {
  const k = `${kind}|${key}`;
  if (!cache.has(k)) {
    const p = (async () => {
      const blob = typeof src === 'string'
        ? await fetch(src).then((r) => { if (!r.ok) throw new Error(`${src} が読めません`); return r.blob(); })
        : src;
      return prepare(blob, kind);
    })();
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return cache.get(k);
}

// 選ぶ画面用の小さな画像（サムネイル）。緑を抜いたあとの見た目で返す。
// 用意済みの小さな画像（assets/案件/_thumbs/）が無い素材と、その場かぎりの素材に使う。
// 1枚ずつ順番に、小さく縮めてから処理するので、枚数が多くても画面は固まらない。
const THUMB_SIDE = 220;
const thumbs = new Map();
let thumbQueue = Promise.resolve();
export function loadThumb(key, src, kind) {
  const k = `${kind}|${key}`;
  if (!thumbs.has(k)) {
    const job = thumbQueue.then(async () => {
      const blob = typeof src === 'string' ? await fetch(src).then((r) => r.blob()) : src;
      const bmp = await createImageBitmap(blob);
      // 2倍の大きさで抜いてから縮める（ふちがなめらかになる）
      const sc = Math.min(1, (THUMB_SIDE * (kind === 'bg' ? 1 : 2)) / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * sc)), h = Math.max(1, Math.round(bmp.height * sc));
      let cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(bmp, 0, 0, w, h);
      bmp.close && bmp.close();
      if (kind !== 'bg') {
        const id = cx.getImageData(0, 0, w, h);
        const key2 = detectGreen(id.data, w, h);
        if (key2) { keyOut(id.data, w, h, key2); cx.putImageData(id, 0, 0); }
        const b = alphaBox(id.data, w, h) || { x: 0, y: 0, w, h };
        const s2 = Math.min(1, THUMB_SIDE / Math.max(b.w, b.h));
        const c2 = document.createElement('canvas');
        c2.width = Math.max(1, Math.round(b.w * s2)); c2.height = Math.max(1, Math.round(b.h * s2));
        const x2 = c2.getContext('2d');
        x2.imageSmoothingQuality = 'high';
        x2.drawImage(cv, b.x, b.y, b.w, b.h, 0, 0, c2.width, c2.height);
        cv = c2;
      }
      const out = await new Promise((r) => cv.toBlob(r, kind === 'bg' ? 'image/jpeg' : 'image/png', 0.82));
      return URL.createObjectURL(out);
    });
    thumbQueue = job.catch(() => {});
    job.catch(() => thumbs.delete(k));
    thumbs.set(k, job);
  }
  return thumbs.get(k);
}

const byUrl = new Map();
export function remember(url, entry) { byUrl.set(url, entry); }
export function dataUrlFor(url) {
  const e = byUrl.get(url);
  return e ? e.dataUrl() : fetch(url).then((r) => r.blob()).then(toDataUrl);
}
