// 見た目の確認用：ヘッドレスのChromeで、型を実寸のPNGに書き出して _check/ に置く。
// 使い方（リポジトリの直下で）：
//   python3 -m http.server 8765 &        ← 先にローカルで配る
//   PW_DIR=/path/to/node_modules/の親 node scripts/check.mjs [sample|thumb|long|colors|empty|new|green|proto|all]
//   tone ＝ トンマナの見本を docs/check/ に置く（アジセラで型1〜6・横に並べた1枚・BIBIで型1・5・6・文字の飾りの見本・飾りパネルの画面）
//   new ＝ 型4〜6の見本を docs/check/ に置く（アジセラ・BIBIの色で各1枚＋リッチメニューをスマホ幅に縮めたもの）
//   kit ＝ ブランドキットまわりの見本を docs/check/ に置く（ブランドキットの画面・素材を入れる窓・Geminiに渡す文・ロゴを入れた型1〜6。
//          自分でリポジトリの写しを配るので、python3 -m http.server は要らない。BASE_OLD を付けると、型1のアジセラの「直す前と後」も作る）
//   menu ＝ 上のメニュー・ポップアップ2つ・「背景・キャラクター生成」の画面・設定の窓・型の小さな絵の見本を docs/check/ に置く（にせの Anthropic を使う。本物の API は呼ばない）
//   manual ＝ 使い方マニュアル（manual.html）に載せる画面の写しを docs/manual/ に作り直す
//   直す前と後を並べる： BASE_OLD=http://localhost:8766/ PW_DIR=… node scripts/check.mjs finish
//     （BASE_OLD は、直す前のコミットを別のフォルダに出して配ったもの。docs/check/ に3枚できる）
// playwright-core が要る（npm i playwright-core を、どこか別のフォルダで）。

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev, TEST_TOKEN, TEST_CLAUDE_KEY } from './devserver.mjs';

const require = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_check');
const BASE = process.env.BASE || 'http://localhost:8765/';
const what = process.argv[2] || 'all';
const want = (k) => what === 'all' || what === k;
fs.mkdirSync(OUT, { recursive: true });

const OLD3 = ['kokuchi', 'tokuten-list', 'tokucho-3'];
const NEW3 = ['event-multi', 'banner-wide', 'menu-2x2'];
const TPLS = [...OLD3, ...NEW3];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null; // ONLY=menu-2x2 で型をしぼる
const pickT = (l) => (only ? l.filter((t) => only.includes(t)) : l);
const PALETTES = {
  'kon-kin': { main: '#1b2a5c', accent: '#c9a24a', text: '#1b2340', em: '#b07a1e' },
  'midori-kin': { main: '#1f6b4a', accent: '#c9a24a', text: '#17301f', em: '#1c7d55' },
  'mizu-ki': { main: '#3db4e6', accent: '#f6cf3a', text: '#123a55', em: '#0c7fc0' },
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1500 }, deviceScaleFactor: 1 });

async function open(t, p = process.env.PROJECT || 'bibi') { // PROJECT=ajisera で、ほかの案件のトンマナでも確かめられる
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
  const imgs = files.map((f) => `<img src="data:image/${/\.jpe?g$/.test(f) ? 'jpeg' : 'png'};base64,${fs.readFileSync(path.isAbsolute(f) ? f : path.join(OUT, f)).toString('base64')}" style="height:${height}px;display:block">`).join('');
  await page.setContent(`<body style="margin:0;background:${bg}"><div id="s" style="display:inline-flex;gap:12px;padding:12px;background:${bg}">${imgs}</div></body>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await (await page.$('#s')).screenshot({ path: path.isAbsolute(name) ? name : path.join(OUT, name) });
  await page.close();
  console.log('sheet', name);
}

if (want('sample')) {
  for (const t of OLD3) {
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
  for (const t of pickT(TPLS)) {
    const page = await open(t);
    await page.evaluate(() => {
      const v = window.RIM.values();
      for (const k of Object.keys(v)) if (v[k] && v[k].url) v[k] = null;
      window.RIM.draw();
    });
    await save(page, path.join(ROOT, 'templates', t, 'thumb.png'), { width: 360 });
    await page.close();
  }
}

// 2倍の長さの文言（**や__の記法は1回ぶんだけ残す）。素材以外の文字を全部2倍にする
const LONG_FN = `(v) => {
  const twice = (s) => s.split('\\n').map((l) => l + l.replace(/\\*\\*|__/g, '')).join('\\n');
  const walk = (o) => { for (const k of Object.keys(o)) { const x = o[k]; if (typeof x === 'string') o[k] = twice(x); else if (Array.isArray(x)) x.forEach(walk); } };
  walk(v);
}`;
if (want('long')) {
  const list = pickT(TPLS);
  for (const t of list) {
    const page = await open(t);
    await page.evaluate((src) => { new Function(`return ${src}`)()(window.RIM.values()); window.RIM.buildForm(); window.RIM.draw(); }, LONG_FN);
    await save(page, `long_${t}.png`);
    await page.close();
  }
  await sheet('sheet_long.png', list.map((t) => `long_${t}.png`), { height: 620 });
}

if (want('colors')) {
  const list = pickT(TPLS);
  for (const [pn, pal] of Object.entries(PALETTES)) {
    for (const t of list) {
      const page = await open(t);
      await page.evaluate((pal) => window.RIM.setColors(pal), pal);
      await save(page, `color_${pn}_${t}.png`);
      await page.close();
    }
    await sheet(`sheet_color_${pn}.png`, list.map((t) => `color_${pn}_${t}.png`), { height: 620 });
  }
}

// 任意の項目を全部空にする（型4〜6）。残すのは、見出しと、繰り返しの中のいちばん大事な1項目だけ
if (want('empty')) {
  const KEEP = { 'event-multi': ['headline', 'dates', 'date'], 'banner-wide': ['headline'], 'menu-2x2': ['headline', 'buttons', 'title'] };
  for (const t of pickT(NEW3)) {
    for (const [pn, pal] of [['bibi', null], ['mizu-ki', PALETTES['mizu-ki']]]) {
      const page = await open(t);
      await page.evaluate(([keep, pal]) => {
        const walk = (o) => { for (const k of Object.keys(o)) { const x = o[k]; if (Array.isArray(x)) x.forEach(walk); else if (!keep.includes(k)) o[k] = typeof x === 'string' ? '' : null; } };
        walk(window.RIM.values());
        if (pal) window.RIM.setColors(pal);
        window.RIM.buildForm(); window.RIM.draw();
      }, [KEEP[t], pal]);
      await save(page, `empty_${pn}_${t}.png`);
      await page.close();
    }
  }
  await sheet('sheet_empty.png', pickT(NEW3).flatMap((t) => [`empty_bibi_${t}.png`, `empty_mizu-ki_${t}.png`]), { height: 520 });
}

// 型4〜6の見本（docs/check/ に置く）と、個数ちがい・素材つき（_check/）
if (want('new')) {
  const DOCS = path.join(ROOT, 'docs', 'check');
  const PRESET = { 'event-multi': 'setsumeikai-2kaijo', 'banner-wide': 'kinkyu-banner', 'menu-2x2': 'richmenu' };
  const N = { 'event-multi': 9, 'banner-wide': 10, 'menu-2x2': 11 };
  const openQ = async (q) => {
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()); });
    page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
    await page.goto(`${BASE}?${q}`);
    await page.evaluate(() => window.RIM.ready);
    return page;
  };
  const jpeg = async (page, name) => {
    const r = await page.evaluate(async () => {
      const j = await window.RIM.makeJpeg();
      const data = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(j.blob); });
      return { data, quality: j.quality, fits: j.fits };
    });
    const buf = Buffer.from(r.data.split(',')[1], 'base64');
    fs.writeFileSync(path.join(OUT, name), buf);
    console.log('saved', `_check/${name}`, `${Math.round(buf.length / 1000)}KB・画質${r.quality}・${r.fits ? '上限に収まる' : '上限を超える'}`);
  };
  for (const t of pickT(NEW3)) {
    // アジセラ：文言セットそのまま（素材なし）
    let page = await openQ(`project=ajisera&preset=${PRESET[t]}`);
    await save(page, path.join(DOCS, `${N[t]}_${t}_ajisera.png`));
    await jpeg(page, `new_${t}_ajisera.jpg`);
    if (t === 'menu-2x2') {
      await save(page, path.join(DOCS, '12_menu-2x2_sumaho390.png'), { width: 390 });
      console.log('  タップの範囲', JSON.stringify(await page.evaluate(() => window.RIM.tapAreas())));
    }
    await page.close();
    // BIBI：型の見本の文言＋BIBIの素材
    page = await open(t, 'bibi');
    await page.evaluate(async (t) => {
      if (t === 'event-multi') { await window.RIM.pick('bg', 'bg_pink.jpg'); }
      if (t === 'banner-wide') { await window.RIM.pick('person', 'person_green.jpg'); }
      if (t === 'menu-2x2') { await window.RIM.pick('image', 'person_green.jpg'); }
    }, t);
    await save(page, path.join(DOCS, `${N[t]}_${t}_bibi.png`));
    await jpeg(page, `new_${t}_bibi.jpg`);
    // 素材・個数ちがい
    if (t === 'event-multi') {
      await page.evaluate(async () => { await window.RIM.pick('bg2', 'bg_pink.jpg'); const v = window.RIM.values(); v.dates.push({ name: '福岡会場', date: '12月27日（土）', time: '13:00〜15:00', note: '博多駅から徒歩5分' }); window.RIM.draw(); });
      await save(page, 'new_event-multi_2photo_3dates.png');
      await page.evaluate(() => { const v = window.RIM.values(); v.dates.length = 1; v.bg = null; v.bg2 = null; window.RIM.draw(); });
      await save(page, 'new_event-multi_1date.png');
    }
    if (t === 'banner-wide') {
      await page.evaluate(async () => { await window.RIM.pick('left', 'person_green.jpg'); });
      await save(page, 'new_banner-wide_both.png');
      await page.evaluate(async () => { window.RIM.values().person = null; window.RIM.draw(); });
      await save(page, 'new_banner-wide_left.png');
      await page.evaluate(async () => { window.RIM.values().left = null; window.RIM.draw(); });
      await save(page, 'new_banner-wide_none.png');
    }
    if (t === 'menu-2x2') {
      await page.evaluate(async () => { await window.RIM.pick('buttons.0.icon', 'person_green.jpg'); await window.RIM.pick('buttons.1.icon', 'bg_pink.jpg'); });
      await save(page, 'new_menu-2x2_icons.png');
      await page.evaluate(() => { window.BASE = JSON.parse(JSON.stringify(window.RIM.values().buttons.map((b) => ({ ...b, icon: null })))); });
      for (const n of [2, 3, 5, 6]) {
        await page.evaluate((n) => { const v = window.RIM.values(); v.buttons = Array.from({ length: n }, (_, i) => ({ ...window.BASE[i % 4] })); window.RIM.draw(); }, n);
        await save(page, `new_menu-2x2_${n}.png`);
        console.log('  タップの範囲', JSON.stringify(await page.evaluate(() => window.RIM.tapAreas())));
      }
    }
    await page.close();
  }
}

// トンマナの見本（docs/check/ に置く）
if (what === 'tone') {
  const DOCS = path.join(ROOT, 'docs', 'check');
  const openQ = async (q) => {
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()); });
    page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
    await page.goto(`${BASE}?${q}`);
    await page.evaluate(() => window.RIM.ready);
    return page;
  };
  const put = async (page, p) => { await page.evaluate(async (p) => { await window.RIM.applyPreset(p, ''); await window.RIM.S.fontsReady; }, p); };
  // アジセラ：型2・4・5・6は文言セットそのまま。型1・3は文言セットが無いので、ここだけの見本の文言
  const AJI = [
    ['kokuchi', { template: 'kokuchi', values: { kicker: '作業の9割はAIにお任せ！', headline: 'スマホ1台ではじめる\n__**Shopee物販**の**はじめ方**__', event: '無料オンライン\n説明会\n開催決定', month: '1', day: '10', weekday: '土', time: '20時〜', note: 'ZOOMにて開催／参加費無料', tag: '今すぐタップして', button: '無料で参加枠を確保する' } }],
    ['tokuten-list', '5dai-tokuten'],
    ['tokucho-3', { template: 'tokucho-3', values: { band: 'LINE登録で無料プレゼント', kicker: 'はじめてでも安心してはじめられる', headline: '選ばれる**3つの理由**', cards: [{ title: 'AIにお任せ', desc: '出品の作業は\n**9割をAI**が\nやってくれる' }, { title: '海外に売れる', desc: '日本の商品が\n**マレーシア**で\n人気' }, { title: '個別サポート', desc: 'はじめの出品まで\n**マンツーマン**で\n伴走' }], catch: 'まずは**無料**の説明会へ', button: '無料で参加枠を確保する' } }],
    ['event-multi', 'setsumeikai-2kaijo'], ['banner-wide', 'kinkyu-banner'], ['menu-2x2', 'richmenu'],
  ];
  const files = [];
  for (const [i, [t, src]] of AJI.entries()) {
    const page = await openQ(typeof src === 'string' ? `project=ajisera&preset=${src}` : 'project=ajisera');
    if (typeof src !== 'string') await put(page, src);
    const f = path.join(DOCS, `13_tone_ajisera_${i + 1}_${t}.png`);
    await save(page, f);
    files.push(f);
    await page.close();
  }
  await sheet(path.join(DOCS, '14_tone_ajisera_narabi.png'), [path.join(ROOT, 'docs', 'ref', 'ajisera_kotei-banner.jpg'), ...files], { height: 640, bg: '#555' });
  // BIBI：型1・5・6
  for (const [n, t, pick] of [[1, 'kokuchi', null], [5, 'banner-wide', ['person', 'person_green.jpg']], [6, 'menu-2x2', ['image', 'person_green.jpg']]]) {
    const page = await open(t, 'bibi');
    if (pick) await page.evaluate(([f, file]) => window.RIM.pick(f, file), pick);
    await save(page, path.join(DOCS, `15_tone_bibi_${n}_${t}.png`));
    await page.close();
  }
  // 文字の飾りを全部使った見本（強調・太字・下線・色・大きさ4段階）
  {
    const DECO = { template: 'tokucho-3', values: { band: '{大:本日}{#ffe36e:締切！}', kicker: '{太:はじめて}でも__安心して__{大:続けられる}', headline: '{小:選ばれる}**3つ**の{特大:理由}', cards: [
      { title: '{main:強調}と太字', desc: 'ここが**強調**\nここが{太:太字}\nここは標準' },
      { title: '下線と{em:色}', desc: 'ここが__下線__\n{main:主役の色}と{badge:札の色}\n{#1a8f5a:ほかの色（緑）}' },
      { title: '大きさ{大:4段階}', desc: '{小:小さく}・標準\n{大:大きく}\n{特大:特大}' }], catch: 'まずは**無料**の{大:説明会}へ', button: '無料で参加枠を確保する' } };
    for (const pj of ['ajisera', 'bibi']) {
      const page = await openQ(`project=${pj}`);
      await put(page, DECO);
      await save(page, pj === 'ajisera' ? path.join(DOCS, '16_deco_all.png') : 'deco_all_bibi.png');
      await page.close();
    }
  }
  // 飾りパネルが見える状態の画面
  {
    const page = await openQ('project=ajisera&preset=5dai-tokuten');
    await page.setViewportSize({ width: 1500, height: 980 });
    await page.evaluate(() => window.RIM.S.fontsReady);
    await page.evaluate(() => { document.querySelector('#decoBar').scrollIntoView({ block: 'start' }); window.RIM.select('headline', 0, 4); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DOCS, '17_deco_panel.png') });
    await page.close();
    console.log('saved docs/check/17_deco_panel.png');
  }
}

// ブランドキットまわりの見本（docs/check/ に置く）
if (what === 'kit') {
  const DOCS = path.join(ROOT, 'docs', 'check');
  const dev = await startDev();
  const kctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  await kctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await kctx.addInitScript(([api, tok]) => { localStorage.setItem('rim.gh', JSON.stringify({ api })); localStorage.setItem('rim.token', tok); }, [dev.api, TEST_TOKEN]);
  const openK = async (q) => {
    const page = await kctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('  [console]', m.text()); });
    page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
    await page.goto(`${dev.base}?${q}`);
    await page.evaluate(() => window.RIM.ready);
    await page.evaluate(() => window.RIM.S.fontsReady);
    return page;
  };
  const LOGO = (fill, ink) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 96" width="360" height="96"><rect x="2" y="2" width="356" height="92" rx="18" fill="${fill}"/><circle cx="50" cy="48" r="26" fill="${ink}"/><text x="92" y="64" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="46" fill="${ink}" letter-spacing="3">LOGO 見本</text></svg>`);
  const KOKUCHI = { template: 'kokuchi', values: { kicker: '作業の9割はAIにお任せ！', headline: 'スマホ1台ではじめる\n__**Shopee物販**の**はじめ方**__', event: '無料オンライン\n説明会\n開催決定', month: '1', day: '10', weekday: '土', time: '20時〜', note: 'ZOOMにて開催／参加費無料', tag: '今すぐタップして', button: '無料で参加枠を確保する' } };
  const TOKUCHO = { template: 'tokucho-3', values: { band: 'LINE登録で無料プレゼント', kicker: 'はじめてでも安心してはじめられる', headline: '選ばれる**3つの理由**', cards: [{ title: 'AIにお任せ', desc: '出品の作業は\n**9割をAI**が\nやってくれる' }, { title: '海外に売れる', desc: '日本の商品が\n**マレーシア**で\n人気' }, { title: '個別サポート', desc: 'はじめの出品まで\n**マンツーマン**で\n伴走' }], catch: 'まずは**無料**の説明会へ', button: '無料で参加枠を確保する' } };
  const put = async (page, p) => { await page.evaluate(async (p) => { await window.RIM.applyPreset(p, ''); await window.RIM.S.fontsReady; }, p); };

  // 1. ブランドキットを開いた画面（アジセラ）
  {
    const page = await openK('project=ajisera');
    await put(page, KOKUCHI);
    await page.click('#kit > summary');
    await page.waitForSelector('#kitParts .kp-opt');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(DOCS, '18_kit_open.png') });
    await page.evaluate(() => document.querySelector('#kitFonts').closest('.ks').scrollIntoView({ block: 'start' }));
    await page.click('#kitFonts .fp-btn[data-role="display"]');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(DOCS, '18b_kit_fonts.png') });
    await page.click('#kitFonts .fp-btn[data-role="display"]');
    await page.evaluate(() => document.querySelector('#kitParts').closest('.ks').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DOCS, '18c_kit_parts.png') });
    // 3. 「Geminiに渡す文」をコピーしたところ（背景・人物・飾りの3つの中身は _check/gemini_*.txt にも置く）
    for (const [k] of [['bg'], ['person'], ['deco']]) fs.writeFileSync(path.join(OUT, `gemini_${k}.txt`), await page.evaluate((k) => window.RIM.gemText(k), k));
    await page.selectOption('#gemKind', 'person');
    await page.click('#gemCopy');
    await page.evaluate(() => document.querySelector('#kitArt').closest('.ks').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DOCS, '20_gemini_copy.png') });
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    console.log('saved docs/check/18_kit_open.png 18b 18c 20_gemini_copy.png', clip.includes('#00FF00') ? '（コピーの中身に緑の指定あり）' : '（クリップボードは読めず）');
    // 2. 素材を入れて種類を選んでいる画面
    await page.evaluate(() => document.querySelector('#kitAssets').closest('.ks').scrollIntoView({ block: 'start' }));
    await page.setInputFiles('#kitAssetFile', [
      { name: 'Gemini_背景.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(ROOT, 'assets/bibi/bg_pink.jpg')) },
      { name: 'Gemini_キャラ.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(ROOT, 'assets/bibi/person_green.jpg')) },
      { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: LOGO('#1c3355', '#f8d874') },
    ]);
    await page.waitForFunction(() => document.querySelectorAll('#intake .in-row').length === 3 && [...document.querySelectorAll('#intake .in-thumb')].every((t) => t.style.backgroundImage));
    await page.focus('#intake .in-kind');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DOCS, '19_intake.png') });
    console.log('saved docs/check/19_intake.png');
    await page.close();
  }
  // 5. ロゴを入れた型1〜6（アジセラ・BIBI）
  for (const [pj, logo] of [['ajisera', LOGO('#ffffff', '#1c3355')], ['bibi', LOGO('#ffffff', '#d51f58')]]) {
    const SRC = pj === 'ajisera'
      ? [['kokuchi', KOKUCHI], ['tokuten-list', '5dai-tokuten'], ['tokucho-3', TOKUCHO], ['event-multi', 'setsumeikai-2kaijo'], ['banner-wide', 'kinkyu-banner'], ['menu-2x2', 'richmenu']]
      : TPLS.map((t) => [t, null]);
    const files = [];
    for (const [t, src] of SRC) {
      const page = await openK(typeof src === 'string' ? `project=${pj}&preset=${src}` : `project=${pj}&t=${t}`);
      if (src && typeof src !== 'string') await put(page, src);
      await page.evaluate(async (b64) => {
        const blob = await fetch(`data:image/svg+xml;base64,${b64}`).then((r) => r.blob());
        const [a] = window.RIM.addSession([{ key: 'logo', name: 'logo_mihon.svg', kind: 'logo', blob }]);
        window.RIM.S.session.length = 1;
        await window.RIM.pickAsset('logo', a);
        await window.RIM.S.fontsReady;
      }, logo.toString('base64'));
      const f = `logo_${pj}_${t}.png`;
      await save(page, f);
      files.push(f);
      await page.close();
    }
    await sheet(path.join(DOCS, pj === 'ajisera' ? '22_logo_all_ajisera.png' : '22b_logo_all_bibi.png'), files, { height: 640, bg: '#555' });
  }
  // 4. 型1（告知型）のアジセラ：直す前と後
  if (process.env.BASE_OLD) {
    const shot = async (base, q) => {
      const page = await ctx.newPage();
      await page.goto(`${base}?${q}`);
      await page.evaluate(() => window.RIM.ready);
      await put(page, KOKUCHI);
      const data = await page.evaluate(async () => { const b = await window.RIM.makePng(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); });
      await page.close();
      return data;
    };
    const [o, n] = [await shot(process.env.BASE_OLD, 'project=ajisera'), await shot(dev.base, 'project=ajisera')];
    const page = await ctx.newPage();
    const ref = `data:image/jpeg;base64,${fs.readFileSync(path.join(ROOT, 'docs/ref/ajisera_kotei-banner.jpg')).toString('base64')}`;
    const cell = (label, src) => `<figure style="margin:0"><figcaption style="font:700 22px/1.4 'Hiragino Sans',sans-serif;color:#fff;padding:0 0 8px">${label}</figcaption><img src="${src}" style="height:900px;display:block"></figure>`;
    await page.setContent(`<body style="margin:0;background:#444"><div id="s" style="display:inline-flex;gap:16px;padding:16px;background:#444;align-items:flex-start">${cell('手本（固定投稿のバナー）', ref)}${cell('直す前', o)}${cell('直した後（見出しの下線を軽く・地を手本寄りに）', n)}</div></body>`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await (await page.$('#s')).screenshot({ path: path.join(DOCS, '21_kokuchi_ajisera_before-after.png') });
    await page.close();
    console.log('saved docs/check/21_kokuchi_ajisera_before-after.png');
  }
  await kctx.close();
  dev.close();
}

// 上のメニュー・ポップアップ・「背景・キャラクター生成」・設定・型の小さな絵（docs/check/ に置く）
if (what === 'menu') {
  const DOCS = path.join(ROOT, 'docs', 'check');
  const dev = await startDev();
  const mk = async (w, hgt) => {
    const c = await browser.newContext({ viewport: { width: w, height: hgt }, deviceScaleFactor: 1 });
    await c.addInitScript(([api, an]) => { localStorage.setItem('rim.gh', JSON.stringify({ api })); localStorage.setItem('rim.an', JSON.stringify({ api: an })); }, [dev.api, dev.anApi]);
    const page = await c.newPage();
    page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
    return page;
  };
  const openM = async (page, q) => { await page.goto(`${dev.base}?${q}`); await page.evaluate(() => window.RIM.ready); await page.evaluate(() => window.RIM.S.fontsReady); await page.waitForTimeout(500); };
  const shot = async (page, name, sel) => { await page.waitForTimeout(350); if (sel) await (await page.$(sel)).screenshot({ path: path.join(DOCS, name) }); else await page.screenshot({ path: path.join(DOCS, name) }); console.log('saved docs/check/' + name); };
  const TALK = 'えーと、30代の男の人が、夜の部屋でノートパソコンを見てガッツポーズしてる。画面にはチャートが映ってて、うれしそうな顔。ちょっとコミカルな感じで';
  // 上のメニュー（広い画面と、幅1200px）
  const page = await mk(1500, 950);
  await openM(page, 'project=ajisera');
  await shot(page, '23_menu_top.png');
  const narrow = await mk(1200, 700);
  await openM(narrow, 'project=ajisera');
  await shot(narrow, '23b_menu_top_1200.png', '.top');
  await narrow.context().close();
  // ポップアップ2つ
  const tall = await mk(1500, 1250);
  await openM(tall, 'project=ajisera');
  await tall.click('#openHelpTpl');
  await tall.waitForFunction(() => document.querySelectorAll('#helpTplNow tr').length > 1);
  await shot(tall, '24_help_tpl.png', '#helpTpl');
  await tall.keyboard.press('Escape');
  await tall.click('#openHelpChar');
  await shot(tall, '25_help_char.png', '#helpChar');
  await tall.keyboard.press('Escape');
  await tall.context().close();
  // 生成の画面：入力前 → 鍵なし → 設定の窓 → 鍵あり（できたあと）→ 失敗
  await page.click('#openGen');
  await page.waitForFunction(() => !document.querySelector('#gen').hidden);
  await shot(page, '26_gen_empty.png');
  await page.fill('#genInput', TALK);
  await page.click('#genMake');
  await page.waitForFunction(() => !document.querySelector('#genOutBox').hidden);
  await page.evaluate(() => document.querySelector('#genInput').closest('.step').scrollIntoView({ block: 'start' }));
  await shot(page, '26c_gen_nokey.png');
  await page.click('#openSettings');
  await page.fill('#claudeInput', TEST_CLAUDE_KEY);
  await page.click('#claudeSave');
  await page.waitForFunction(() => document.querySelector('#claudeMsg').textContent.includes('登録しました'));
  await page.click('#claudeSec .howkey summary');
  await shot(page, '27_settings_claude.png', '#settings');
  await page.click('#settingsClose');
  await page.click('#genMake');
  await page.waitForFunction(() => document.querySelector('#genNote').hidden && !document.querySelector('#genMake').disabled);
  await shot(page, '26b_gen_done.png');
  await page.evaluate(() => document.querySelector('#gen').scrollTo(0, document.querySelector('#gen').scrollHeight));
  await shot(page, '26e_gen_bottom.png');
  dev.an.fail = { status: 529, type: 'overloaded_error', message: 'Overloaded' };
  await page.click('#genMake');
  await page.waitForFunction(() => !!document.querySelector('#genNote.err'));
  await page.evaluate(() => document.querySelector('#genInput').closest('.step').scrollIntoView({ block: 'start' }));
  await shot(page, '26d_gen_fail.png');
  // 型の小さな絵（アジセラ・BIBI・12月JV）
  for (const p of ['ajisera', 'bibi', '12-jv-fx']) {
    await openM(page, `project=${p}`);
    await page.waitForFunction(() => document.querySelectorAll('#templates .th.live').length === document.querySelectorAll('#templates .tpl-card').length);
    await shot(page, `28_thumbs_${p}.png`, '#panel .step:nth-of-type(2)');
  }
  await page.context().close();
  dev.close();
}

// 使い方マニュアルの画面の写し（docs/manual/ に置く）
if (what === 'manual') {
  const DIR = path.join(ROOT, 'docs', 'manual');
  fs.mkdirSync(DIR, { recursive: true });
  const dev = await startDev();
  const mctx = await browser.newContext({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 1 });
  await mctx.addInitScript(([api, an]) => { localStorage.setItem('rim.gh', JSON.stringify({ api })); localStorage.setItem('rim.an', JSON.stringify({ api: an })); }, [dev.api, dev.anApi]);
  const page = await mctx.newPage();
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const shot = async (name, sel) => { await page.waitForTimeout(350); if (sel) await (await page.$(sel)).screenshot({ path: path.join(DIR, name) }); else await page.screenshot({ path: path.join(DIR, name) }); console.log('saved docs/manual/' + name); };
  const top = (sel) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), sel);
  await page.goto(`${dev.base}?project=ajisera&preset=5dai-tokuten`);
  await page.evaluate(() => window.RIM.ready);
  await page.evaluate(() => window.RIM.S.fontsReady);
  // 1 鍵
  await shot('1_top.png');
  await page.click('#openSettings');
  await page.click('#settings .howkey summary');
  await shot('1_settings.png', '#settings');
  await page.fill('#tokenInput', TEST_TOKEN);
  await page.click('#tokenSave');
  await page.waitForFunction(() => document.querySelector('#tokenMsg').textContent.includes('登録しました'));
  await page.click('#settings .howkey summary');
  await shot('1_settings_done.png', '#settings');
  // Claude の鍵（背景・キャラクター生成で使う）
  await page.fill('#claudeInput', TEST_CLAUDE_KEY);
  await page.click('#claudeSave');
  await page.waitForFunction(() => document.querySelector('#claudeMsg').textContent.includes('登録しました'));
  await page.click('#claudeSec .howkey summary');
  await page.evaluate(() => document.querySelector('#claudeSec').scrollIntoView({ block: 'start' }));
  await shot('1_settings_claude.png', '#settings');
  await page.click('#settingsClose');
  // 2 案件
  await shot('2_project.png', '#panel .step');
  await page.selectOption('#project', '__new');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', '〇〇スクール');
  await shot('2_new.png', '#askBox');
  await page.keyboard.press('Escape');
  // 3 ブランドキット
  await page.click('#kit > summary');
  await page.waitForSelector('#kitParts .kp-opt');
  await page.waitForTimeout(900);
  await shot('3_kit.png');
  await top('#kitFonts');
  await page.click('#kitFonts .fp-btn[data-role="display"]');
  await page.waitForTimeout(700);
  await shot('3_fonts.png');
  await page.click('#kitFonts .fp-btn[data-role="display"]');
  await page.evaluate(() => document.querySelector('#kitParts').closest('.ks').scrollIntoView({ block: 'start' }));
  await shot('3_parts.png');
  // 4 背景・キャラクター生成（新しい画面）
  await page.click('#openGen');
  await page.waitForFunction(() => !document.querySelector('#gen').hidden);
  await page.fill('#genInput', 'えーと、30代の男の人が、夜の部屋でノートパソコンを見てガッツポーズしてる。画面にはチャートが映ってて、うれしそうな顔。ちょっとコミカルな感じで');
  await shot('4_gen.png');
  await page.click('#genMake');
  await page.waitForFunction(() => !document.querySelector('#genOutBox').hidden && !document.querySelector('#genMake').disabled);
  await page.evaluate(() => document.querySelector('#genOutBox').closest('.step').scrollIntoView({ block: 'start' }));
  await shot('4_gen_done.png');
  await page.click('#genBack');
  await page.waitForFunction(() => document.querySelector('#gen').hidden);
  // 4 今までのやり方（ブランドキットの「Geminiに渡す文をコピー」）・素材
  await page.selectOption('#gemKind', 'person');
  await page.click('#gemCopy');
  await page.evaluate(() => document.querySelector('#kitArt').closest('.ks').scrollIntoView({ block: 'start' }));
  await shot('4_gemini.png');
  await page.evaluate(() => document.querySelector('#kitAssets').closest('.ks').scrollIntoView({ block: 'start' }));
  await page.setInputFiles('#kitAssetFile', [
    { name: 'Gemini_背景.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(ROOT, 'assets/bibi/bg_pink.jpg')) },
    { name: 'Gemini_キャラ.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(ROOT, 'assets/bibi/person_green.jpg')) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('#intake .in-row').length === 2 && [...document.querySelectorAll('#intake .in-thumb')].every((t) => t.style.backgroundImage));
  await shot('4_intake.png');
  await page.click('#inSave');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('保存しました'));
  await shot('4_assets.png');
  await page.click('#kit > summary');
  // 5 型と文言
  await page.evaluate(() => document.querySelectorAll('#panel .step')[1].scrollIntoView({ block: 'start' }));
  await shot('5_template.png');
  await page.evaluate(() => { document.querySelector('#decoBar').scrollIntoView({ block: 'start' }); window.RIM.select('headline', 0, 4); });
  await shot('5_deco.png');
  // 6 書き出し
  await shot('6_download.png', '.actions');
  // 7 文言セット
  await page.evaluate(() => document.querySelector('.preset-out').scrollIntoView({ block: 'end' }));
  await page.click('#savePreset');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', '1月の特典の案内');
  await shot('7_preset_save.png');
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.preset-row').scrollIntoView({ block: 'center' }));
  await shot('7_preset_open.png', '.preset-row');
  await mctx.close();
  dev.close();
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
