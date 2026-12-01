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
  defringe(d, w, h, key);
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

// 四角い窓でぼかす（窓の中の合計÷窓の広さ。画像の外は0）
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = 0; x <= r && x < w; x++) sum += src[row + x];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      const inn = x + r + 1, o = x - r;
      if (inn < w) sum += src[row + inn];
      if (o >= 0) sum -= src[row + o];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y <= r && y < h; y++) sum += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      const inn = y + r + 1, o = y - r;
      if (inn < h) sum += tmp[inn * w + x];
      if (o >= 0) sum -= tmp[o * w + x];
    }
  }
  return out;
}

// 髪のように細かい輪郭に残る「オリーブ色の縁」とギザギザを消す。
// 細い髪は背景の緑が透けて写るが、緑が少ないので「不透明」と判定され、黄緑がかった硬い縁になる。
// そこで、輪郭の帯の画素を「すぐ内側の色（髪なら髪の色）」と比べ、内側より緑に寄っているぶんだけ
// 緑が混ざっているとみなして、そのぶんを引き（色を内側の色あいに戻し）、同じぶんだけ透明にする。
// 内側と同じ色あいの輪郭（指・肩など）は、緑に寄っていないので変わらない。
function defringe(d, w, h, key) {
  const n = w * h;
  const [kr, kg, kb] = key;
  const Gk = kg - (kr + kb) / 2;
  const R = Math.max(3, Math.round(Math.max(w, h) / 260));
  const solid = new Float32Array(n);
  for (let p = 0; p < n; p++) solid[p] = d[p * 4 + 3] === 255 ? 1 : 0;
  const deep = boxBlur(solid, w, h, Math.round(R * 1.5)); // 1に近い＝輪郭から十分に内側
  const inside = new Float32Array(n), cr = new Float32Array(n), cg = new Float32Array(n), cb = new Float32Array(n);
  let any = false;
  for (let p = 0; p < n; p++) {
    if (deep[p] > 0.985) { inside[p] = 1; cr[p] = d[p * 4]; cg[p] = d[p * 4 + 1]; cb[p] = d[p * 4 + 2]; any = true; }
  }
  if (!any) return;
  // 内側の色の平均を、近い範囲と広い範囲の2通りで持つ（毛先のように細い所は、近くに「内側」が無い）
  const refs = [R * 3, R * 9].map((r) => ({ m: boxBlur(inside, w, h, r), r: boxBlur(cr, w, h, r), g: boxBlur(cg, w, h, r), b: boxBlur(cb, w, h, r) }));
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const a = d[i + 3];
    if (a === 0 || inside[p]) continue;
    const ref = refs[0].m[p] > 0.004 ? refs[0] : refs[1].m[p] > 0.0005 ? refs[1] : null;
    if (!ref) continue;
    const rr = ref.r[p] / ref.m[p], rg = ref.g[p] / ref.m[p], rb = ref.b[p] / ref.m[p];
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (a < 90) {
      // ほとんど透明な画素は、緑を引いた色があてにならない（白や桃色のもやになる）。内側の色にする
      d[i] = rr; d[i + 1] = rg; d[i + 2] = rb;
      r = rr; g = rg; b = rb;
    }
    const mx = Math.max(r, g, b, 32);
    const Gh = ((rg - (rr + rb) / 2) / Math.max(rr, rg, rb, 32)) * mx; // 内側と同じ色あいなら、このくらいの緑
    let c = (g - (r + b) / 2 - Gh) / (Gk - Gh);
    if (!(c > 0.04)) continue;
    c *= c >= 0.1 ? 1 : (c - 0.04) / 0.06; // 小さな差は、なめらかに効き始める
    if (c > 0.85) c = 0.85;
    // 引きすぎて赤紫に転ばない所まで（緑が、赤・青の弱い方を下回らない）。白っぽい指先や肌はここでほぼ0になる
    const lim = Math.max((g - r) / Math.max(1, kg - kr), (g - b) / Math.max(1, kg - kb));
    if (c > lim) c = lim;
    if (!(c > 0.005)) continue;
    const k = 1 - c;
    r = (r - c * kr) / k; g = (g - c * kg) / k; b = (b - c * kb) / k;
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    d[i + 3] = Math.round(a * k);
  }
  // 体から離れて浮いている、ごく薄いもや（細い毛の写りこみ）は消す。
  // 濃い画素のすぐ隣にある薄い画素＝ふつうの輪郭のぼかしは、そのまま残す。
  const strong = new Float32Array(n);
  for (let p = 0; p < n; p++) strong[p] = d[p * 4 + 3] >= 128 ? 1 : 0;
  const near = boxBlur(strong, w, h, 3);
  for (let p = 0; p < n; p++) {
    const a = d[p * 4 + 3];
    if (a === 0 || a >= 128) continue;
    const f = near[p] * 49 / 5; // 7×7の中に濃い画素が5つ以上あれば、そのまま
    if (f < 1) d[p * 4 + 3] = Math.round(a * f);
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
  // SVG（ロゴ）は、そのまま使う（緑抜き・余白の切り落としはしない）
  if (kind !== 'bg' && !/svg/.test(blob.type)) {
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
      if (/svg/.test(blob.type)) return URL.createObjectURL(blob);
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
