// 見た目の確認用：ヘッドレスのChromeで、型を実寸のPNGに書き出して _check/ に置く。
// 使い方（リポジトリの直下で）：
//   python3 -m http.server 8765 &        ← 先にローカルで配る
//   PW_DIR=/path/to/node_modules/の親 node scripts/check.mjs [sample|thumb|long|colors|green|proto|all]
//   直す前と後を並べる： BASE_OLD=http://localhost:8766/ PW_DIR=… node scripts/check.mjs finish
//     （BASE_OLD は、直す前のコミットを別のフォルダに出して配ったもの。docs/check/ に3枚できる）
// playwright-core が要る（npm i playwright-core を、どこか別のフォルダで）。

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_check');
const BASE = process.env.BASE || 'http://localhost:8765/';
const what = process.argv[2] || 'all';
const want = (k) => what === 'all' || what === k;
fs.mkdirSync(OUT, { recursive: true });

const TPLS = ['kokuchi', 'tokuten-list', 'tokucho-3'];
const PALETTES = {
  'kon-kin': { main: '#1b2a5c', accent: '#c9a24a', text: '#1b2340', em: '#b07a1e' },
  'midori-kin': { main: '#1f6b4a', accent: '#c9a24a', text: '#17301f', em: '#1c7d55' },
  'mizu-ki': { main: '#3db4e6', accent: '#f6cf3a', text: '#123a55', em: '#0c7fc0' },
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1500 }, deviceScaleFactor: 1 });

async function open(t, p = 'bibi') {
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  await page.goto(`${BASE}?p=${p}&t=${t}`);
  await page.evaluate(() => window.RIM.ready);
  return page;
}
async function save(page, name, { width } = {}) {
  const data = await page.evaluate(async (w) => {
    let blob = await window.RIM.makePng();
    if (w) {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = w; c.height = Math.round(bmp.height * w / bmp.width);
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
      x.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    }
    return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  }, width || 0);
  const file = path.isAbsolute(name) ? name : path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  const warns = await page.evaluate(() => window.RIM.warns());
  console.log('saved', path.relative(ROOT, file), warns.length ? `長すぎます: ${warns}` : '');
}
// いくつかの画像を横に並べた1枚を作る
async function sheet(name, files, { height = 900, bg = '#888' } = {}) {
  const page = await ctx.newPage();
  const imgs = files.map((f) => `<img src="data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}" style="height:${height}px;display:block">`).join('');
  await page.setContent(`<body style="margin:0;background:${bg}"><div id="s" style="display:inline-flex;gap:12px;padding:12px;background:${bg}">${imgs}</div></body>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await (await page.$('#s')).screenshot({ path: path.join(OUT, name) });
  await page.close();
  console.log('sheet', name);
}

if (want('sample')) {
  for (const t of TPLS) {
    const page = await open(t);
    await save(page, `sample_${t}.png`);
    if (t !== 'kokuchi') {
      // 素材つき（背景・人物・カードの画像）
      await page.evaluate(async (t) => {
        await window.RIM.pick('bg', 'bg_pink.jpg');
        if (t === 'tokuten-list') await window.RIM.pick('person', 'person_green.jpg');
        if (t === 'tokucho-3') { await window.RIM.pick('cards.0.image', 'bg_pink.jpg'); await window.RIM.pick('cards.1.image', 'person_green.jpg'); await window.RIM.pick('cards.2.image', 'bg_pink.jpg'); }
      }, t);
      await save(page, `sample_${t}_sozai.png`);
    } else {
      // プレビュー（画面の表示そのもの）と書き出しのズレを見るための1枚
      await page.setViewportSize({ width: 1700, height: 1500 });
      await page.evaluate(() => window.RIM.S.fontsReady);
      await (await page.$('#stageBox')).screenshot({ path: path.join(OUT, 'preview_kokuchi.png') });
      await page.evaluate(() => { window.RIM.values().person = null; window.RIM.draw(); });
      await save(page, 'sample_kokuchi_no-person.png');
    }
    await page.close();
  }
  // 個数ちがい
  let page = await open('tokuten-list');
  await page.evaluate(() => { window.BASE = JSON.parse(JSON.stringify(window.RIM.values().items)); });
  for (const n of [3, 7]) {
    await page.evaluate((n) => {
      const v = window.RIM.values(); const base = window.BASE;
      v.items = Array.from({ length: n }, (_, i) => ({ ...base[i % 5] }));
      window.RIM.draw();
    }, n);
    await save(page, `sample_tokuten-list_${n}.png`);
  }
  await page.evaluate(() => { window.RIM.values().button = ''; window.RIM.values().kicker = ''; window.RIM.draw(); });
  await save(page, 'sample_tokuten-list_7_no-button.png');
  await page.close();
  page = await open('tokucho-3');
  await page.evaluate(() => { window.BASE = JSON.parse(JSON.stringify(window.RIM.values().cards)); });
  for (const n of [2, 4]) {
    await page.evaluate((n) => {
      const v = window.RIM.values(); const base = window.BASE;
      v.cards = Array.from({ length: n }, (_, i) => ({ ...base[i % 3] }));
      window.RIM.draw();
    }, n);
    await save(page, `sample_tokucho-3_${n}.png`);
  }
  await page.evaluate(() => { const v = window.RIM.values(); v.cards = window.BASE.slice(0, 3); v.band = ''; v.catch = ''; window.RIM.draw(); });
  await save(page, 'sample_tokucho-3_no-band-catch.png');
  await page.close();
  await sheet('sheet_sample.png', ['sample_kokuchi.png', 'sample_kokuchi_no-person.png', 'sample_tokuten-list.png', 'sample_tokuten-list_sozai.png', 'sample_tokucho-3.png', 'sample_tokucho-3_sozai.png'], { height: 700 });
  await sheet('sheet_count.png', ['sample_tokuten-list_3.png', 'sample_tokuten-list_7.png', 'sample_tokuten-list_7_no-button.png', 'sample_tokucho-3_2.png', 'sample_tokucho-3_4.png', 'sample_tokucho-3_no-band-catch.png'], { height: 700 });
}

if (want('thumb')) {
  for (const t of TPLS) {
    const page = await open(t);
    await page.evaluate(() => {
      const v = window.RIM.values();
      for (const k of Object.keys(v)) if (v[k] && v[k].url) v[k] = null;
      window.RIM.S.colors = { main: '#e0366b', accent: '#d6a858', text: '#3a1420', em: '#d51f58' };
      window.RIM.draw();
    });
    await save(page, path.join(ROOT, 'templates', t, 'thumb.png'), { width: 360 });
    await page.close();
  }
}

if (want('long')) {
  const twice = (s) => s.split('\n').map((l) => l + l.replace(/\*\*|__/g, '')).join('\n');
  for (const t of TPLS) {
    const page = await open(t);
    await page.evaluate((src) => {
      const twice = new Function(`return ${src}`)();
      const v = window.RIM.values();
      for (const k of ['kicker', 'headline', 'event', 'note', 'button', 'tag', 'band', 'catch']) if (typeof v[k] === 'string') v[k] = twice(v[k]);
      for (const k of ['items', 'cards']) (v[k] || []).forEach((it) => { for (const f of ['title', 'desc']) if (it[f]) it[f] = twice(it[f]); });
      window.RIM.buildForm(); window.RIM.draw();
    }, twice.toString());
    await save(page, `long_${t}.png`);
    await page.close();
  }
  await sheet('sheet_long.png', TPLS.map((t) => `long_${t}.png`), { height: 800 });
}

if (want('colors')) {
  for (const [pn, pal] of Object.entries(PALETTES)) {
    for (const t of TPLS) {
      const page = await open(t);
      await page.evaluate((pal) => window.RIM.setColors(pal), pal);
      await save(page, `color_${pn}_${t}.png`);
      await page.close();
    }
    await sheet(`sheet_color_${pn}.png`, TPLS.map((t) => `color_${pn}_${t}.png`), { height: 800 });
  }
}

if (want('green') || want('proto')) {
  // 抜いた人物をPNGで取り出す
  const page = await open('kokuchi');
  const data = await page.evaluate(async () => {
    const b = await fetch(window.RIM.values().person.url).then((r) => r.blob());
    return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  });
  fs.writeFileSync(path.join(OUT, 'person_keyed.png'), Buffer.from(data.split(',')[1], 'base64'));
  await page.close();
}

if (want('green')) {
  const b64 = fs.readFileSync(path.join(OUT, 'person_keyed.png')).toString('base64');
  const page = await ctx.newPage();
  const panel = (bg, zoom, pos) => `<div style="width:520px;height:700px;overflow:hidden;background:${bg};position:relative"><img src="data:image/png;base64,${b64}" style="position:absolute;height:${700 * zoom}px;${pos}"></div>`;
  const pink = 'linear-gradient(160deg,#ffd6e2,#f7a8c0)', navy = 'linear-gradient(160deg,#1b2a5c,#0d1533)';
  await page.setContent(`<body style="margin:0"><div id="s" style="display:grid;grid-template-columns:repeat(4,520px);gap:8px;padding:8px;background:#444">
    ${panel(pink, 1, 'left:60px;top:0')}${panel(navy, 1, 'left:60px;top:0')}
    ${panel(pink, 2.6, 'left:-260px;top:-20px')}${panel(navy, 2.6, 'left:-260px;top:-20px')}
    ${panel(pink, 2.6, 'left:-560px;top:-330px')}${panel(navy, 2.6, 'left:-560px;top:-330px')}
    ${panel(pink, 2.6, 'left:20px;top:-380px')}${panel(navy, 2.6, 'left:20px;top:-380px')}
  </div></body>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await (await page.$('#s')).screenshot({ path: path.join(OUT, 'green_check.png') });
  await page.close();
  console.log('saved _check/green_check.png');
}

if (want('proto')) {
  // 試作を、同じ素材・同じWebフォントで描く → 型1と左右に並べる
  let html = fs.readFileSync(path.join(ROOT, '試作_告知型.html'), 'utf8');
  html = html.replace(/Noto Serif CJK JP/g, 'Noto Serif JP').replace(/Noto Sans CJK JP/g, 'Noto Sans JP')
    .replace('<style>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@700;900&family=Noto+Sans+JP:wght@500;900&display=swap"><style>')
    .replace('url(bg.jpg)', `url(${BASE}assets/bibi/bg_pink.jpg)`)
    .replace('src="person.png"', `src="data:image/png;base64,${fs.readFileSync(path.join(OUT, 'person_keyed.png')).toString('base64')}"`);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1040, height: 1300 });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'proto_kokuchi.png') });
  await page.close();
  if (fs.existsSync(path.join(OUT, 'sample_kokuchi.png'))) {
    await sheet('compare_kokuchi.png', ['proto_kokuchi.png', 'sample_kokuchi.png'], { height: 1300 });
  }
}

if (what === 'finish') {
  const OLD = process.env.BASE_OLD;
  if (!OLD) throw new Error('BASE_OLD（直す前を配っているURL）を指定してください');
  const DOCS = path.join(ROOT, 'docs', 'check');
  const openAt = async (base, query) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
    await page.goto(`${base}?${query}`);
    await page.evaluate(() => window.RIM.ready);
    return page;
  };
  const png = async (page) => (await page.evaluate(async () => {
    const blob = await window.RIM.makePng();
    return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  }));
  // 見出しつきで横に並べる
  const board = async (name, panels, { height = 900 } = {}) => {
    const page = await ctx.newPage();
    const cells = panels.map(([label, src, extra = '']) => `<figure style="margin:0"><figcaption style="font:700 22px/1.4 'Hiragino Sans',sans-serif;color:#fff;padding:0 0 8px">${label}</figcaption>${extra || `<img src="${src}" style="height:${height}px;display:block">`}</figure>`).join('');
    await page.setContent(`<body style="margin:0;background:#444"><div id="s" style="display:inline-flex;gap:16px;padding:16px;background:#444;align-items:flex-start">${cells}</div></body>`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await (await page.$('#s')).screenshot({ path: path.join(DOCS, name) });
    await page.close();
    console.log('saved docs/check/' + name);
  };
  const preset = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ajisera/presets/5dai-tokuten.json'), 'utf8'));
  const project = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ajisera/project.json'), 'utf8'));
  const fontPx = (page) => page.evaluate(() => [...document.querySelector('#stage').shadowRoot.querySelectorAll('.ttl')].map((e) => Math.round(parseFloat(getComputedStyle(e).fontSize))).join('・'));

  // 1. 型2：特典名の大きさ
  {
    const setOld = async (page, values) => {
      await page.evaluate(([v, c]) => { Object.assign(window.RIM.values(), v); window.RIM.setColors(c); window.RIM.buildForm(); window.RIM.draw(); }, [values, project.colors]);
      await page.evaluate(() => window.RIM.S.fontsReady);
    };
    const long = JSON.parse(JSON.stringify(preset.values));
    long.items[0].title = '「ズルラク海外物販」完全攻略動画・全12本セット';
    long.items[1].title = 'マレーシアで人気！日本の商品ランキング上位10選';
    const before = await openAt(OLD, 'p=bibi&t=tokuten-list');
    await setOld(before, preset.values);
    const a = [await png(before), await fontPx(before)];
    await setOld(before, long);
    const c = [await png(before), await fontPx(before)];
    await before.close();
    const after = await openAt(BASE, 'project=ajisera&preset=5dai-tokuten');
    const b = [await png(after), await fontPx(after)];
    await after.evaluate(async (v) => { await window.RIM.applyPreset({ template: 'tokuten-list', values: v }, ''); await window.RIM.S.fontsReady; }, long);
    const d = [await png(after), await fontPx(after)];
    await after.close();
    await board('6_tokuten_before-after.png', [
      [`直す前（特典名 ${a[1]}px）`, a[0]], [`直した後（全行 ${b[1]}px）`, b[0]],
      [`もっと長い特典名・直す前（${c[1]}px）`, c[0]], [`もっと長い特典名・直した後（2行に折る ${d[1]}px）`, d[0]],
    ], { height: 820 });
  }
  // 2. 型1：イベント名と日付の間
  {
    const shots = [];
    for (const [label, base, ev] of [['直す前（3行）', OLD, null], ['直した後（3行）', BASE, null], ['直した後（2行）', BASE, '完全攻略ウェビナー\n開催決定'], ['直した後（1行）', BASE, 'ウェビナー開催決定']]) {
      const page = await openAt(base, 'p=bibi&t=kokuchi');
      if (ev) await page.evaluate((e) => { window.RIM.values().event = e; window.RIM.draw(); }, ev);
      await page.evaluate(() => window.RIM.S.fontsReady);
      shots.push([label, await png(page)]);
      await page.close();
    }
    await board('7_kokuchi_before-after.png', shots, { height: 820 });
  }
  // 3. 緑抜き：髪のふち（3倍）
  {
    const keyed = async (base) => {
      const page = await openAt(base, 'p=bibi&t=kokuchi');
      const data = await page.evaluate(async () => {
        const b = await fetch(window.RIM.values().person.url).then((r) => r.blob());
        return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
      });
      await page.close();
      return data;
    };
    const [o, n] = [await keyed(OLD), await keyed(BASE)];
    const pink = 'linear-gradient(160deg,#ffd6e2,#f7a8c0)', navy = 'linear-gradient(160deg,#1b2a5c,#0d1533)';
    const crop = (src, bg, [x, y, w, h], z = 3) => `<div style="width:${w * z}px;height:${h * z}px;overflow:hidden;background:${bg};position:relative"><img src="${src}" style="position:absolute;left:${-x * z}px;top:${-y * z}px;transform-origin:0 0;transform:scale(${z})"></div>`;
    const hair = [690, 200, 160, 330], finger = [0, 480, 300, 200];
    const panels = [];
    for (const [nm, src] of [['直す前', o], ['直した後', n]]) for (const [bn, bg] of [['ピンクの上', pink], ['紺の上', navy]]) panels.push([`髪のふち・${nm}・${bn}（3倍）`, '', crop(src, bg, hair)]);
    await board('8_green_hair_before-after.png', panels);
    const p2 = [];
    for (const [nm, src] of [['直す前', o], ['直した後', n]]) for (const [bn, bg] of [['ピンクの上', pink], ['紺の上', navy]]) p2.push([`指・${nm}・${bn}（2倍）`, '', crop(src, bg, finger, 2)]);
    await board('8b_green_finger_before-after.png', p2);
  }
}

await browser.close();
