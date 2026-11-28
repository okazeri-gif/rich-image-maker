// 画面の操作の確認：ヘッドレスのChromeで、人がやるのと同じクリック・入力・ドラッグをして確かめる。
// 使い方：
//   PW_DIR=/path/to/node_modules/の親 BASE=https://okazeri-gif.github.io/rich-image-maker/ node scripts/uitest.mjs
//   （BASE を省くと http://localhost:8765/）
// 落ちたファイルと画面の写しは _check/ui/ に置く。

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const require = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_check', 'ui');
const BASE = process.env.BASE || 'http://localhost:8765/';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const ok = (name, pass, note = '') => { results.push({ name, pass }); console.log(`${pass ? '○' : '×'} ${name}${note ? `  … ${note}` : ''}`); };

// 何も保存していない、まっさらなブラウザで開く
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('requestfailed', (r) => errors.push(`読めない: ${r.url()}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()}: ${r.url()}`); });

const settle = async () => { await page.evaluate(() => window.RIM.S.fontsReady); await page.waitForTimeout(150); };
const go = async (query = '') => {
  await page.goto(BASE + query, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.RIM.ready);
  await settle();
};
// 何も付けないURLでも開ける（案件は一覧の先頭）
await go();
{
  const first = await page.evaluate(() => ({ project: window.RIM.S.project.id, w: document.querySelector('#stage').shadowRoot.querySelector('.ri-root').offsetWidth }));
  ok('何も付けないURLで開ける', first.w === 1040, `案件 ${first.project}`);
}
await go('?project=bibi');

// 型のカードを押して切り替える（描き終わるまで待つ）
const pickTpl = async (name) => {
  await page.click(`#templates .tpl-card:has-text("${name}")`);
  await page.waitForFunction((n) => window.RIM.S.tpl && window.RIM.S.tpl.def.name === n && document.querySelector('#templates .tpl-card.on')?.textContent.includes(n), name);
  await settle();
};
// プレビュー（シャドウDOMの中）を調べる
const stage = (fn, arg) => page.evaluate(([src, a]) => new Function('root', 'a', `return (${src})(root, a)`)(document.querySelector('#stage').shadowRoot.querySelector('.ri-root'), a), [fn.toString(), arg]);
const NAMES = { kokuchi: '告知型', 'tokuten-list': '特典の一覧型', 'tokucho-3': '3つの特徴カード型' };

// ---------- 0. まっさらな状態で、案件と素材が最初から選べて、3つの型が描ける ----------
{
  const projects = await page.$$eval('#project option', (o) => o.map((x) => x.textContent));
  ok('案件「BIBI」が最初から選べる', projects.includes('BIBI'), projects.join(','));
  const thumbs = await page.$$eval('#form .picker .thumb:not(.none):not(.add)', (t) => t.map((x) => x.title));
  ok('素材2枚（背景・人物）が最初から出ている', thumbs.includes('bg_pink.jpg') && thumbs.includes('person_green.jpg'), thumbs.join(','));
  for (const name of Object.values(NAMES)) {
    await pickTpl(name);
    const info = await stage((root) => ({ w: root.offsetWidth, h: root.offsetHeight, text: root.textContent.replace(/\s+/g, '').length, kids: root.children.length }));
    ok(`型「${name}」が描ける`, info.w === 1040 && info.text > 30 && info.kids > 1, `${info.w}×${info.h}・文字${info.text}字`);
  }
  await pickTpl('告知型');
  await page.screenshot({ path: path.join(OUT, '0_first-open.png') });
}

// ---------- 1. PNGをダウンロード ----------
{
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#download')]);
  const name = dl.suggestedFilename();
  const file = path.join(OUT, name);
  await dl.saveAs(file);
  const buf = fs.readFileSync(file);
  const isPng = buf.subarray(1, 4).toString() === 'PNG';
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  ok('ダウンロード：ファイルが落ちる', isPng && buf.length > 50000, `${Math.round(buf.length / 1024)}KB`);
  ok('ダウンロード：実寸', w === 1040 && h === 1300, `${w}×${h}`);
  ok('ダウンロード：ファイル名が 案件名_型名_年月日_時分.png', /^BIBI_告知型_\d{8}_\d{4}\.png$/.test(name), name);
  const status = await page.textContent('#status');
  ok('ダウンロード：画面に「保存しました」と出る', status.includes('保存しました'), status);
}

// ---------- 2. 画像のドラッグ＆ドロップ ----------
{
  // 緑の背景の人物の画像を、ファイルとして人物の欄に落とす
  const dt = await page.evaluateHandle(async () => {
    const blob = await fetch('assets/bibi/person_green.jpg').then((r) => r.blob());
    const d = new DataTransfer();
    d.items.add(new File([blob], 'ドラッグの確認.jpg', { type: 'image/jpeg' }));
    return d;
  });
  const sel = '#form .fld[data-path="person"] .picker';
  await page.dispatchEvent(sel, 'dragover', { dataTransfer: dt });
  const hot = await page.$eval(sel, (el) => el.classList.contains('drag'));
  await page.dispatchEvent(sel, 'drop', { dataTransfer: dt });
  await page.waitForSelector(`${sel} .thumb .tmp`);
  await page.waitForFunction((s) => { const t = document.querySelector(`${s} .thumb.on`); return t && t.style.backgroundImage.includes('blob:'); }, sel);
  await settle();
  ok('ドラッグ：落とす場所の色が変わる', hot);
  const val = await page.evaluate(() => window.RIM.values().person);
  ok('ドラッグ：その場かぎりの素材として選ばれる', val && val.id.startsWith('tmp:') && val.name === 'ドラッグの確認.jpg', val && val.name);
  const shown = await stage((root, url) => { const im = [...root.querySelectorAll('img')].find((i) => i.src === url); return im ? { w: im.naturalWidth, h: im.naturalHeight, vis: im.offsetHeight } : null; }, val.url);
  ok('ドラッグ：プレビューに出る', !!shown && shown.vis > 100, shown ? `${shown.w}×${shown.h}` : '');
  // 緑が抜けているか：画像の四すみが透明で、緑の画素が残っていない
  const px = async (url) => page.evaluate(async (u) => {
    const bmp = await createImageBitmap(await fetch(u).then((r) => r.blob()));
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let green = 0, clear = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 10) clear++;
      else if (d[i + 3] > 200 && d[i + 1] > 90 && d[i + 1] > d[i] * 1.35 && d[i + 1] > d[i + 2] * 1.35) green++;
    }
    return { n: d.length / 4, green, clear, corner: d[3] };
  }, url);
  const a = await px(val.url);
  ok('ドラッグ：緑が自動で抜ける（プレビューの画像）', a.corner === 0 && a.green / a.n < 0.0005 && a.clear / a.n > 0.15, `緑の残り${a.green}画素・透明${Math.round(a.clear / a.n * 100)}%`);
  const turl = await page.$eval(`${sel} .thumb.on`, (t) => t.style.backgroundImage.slice(5, -2));
  const b = await px(turl);
  ok('ドラッグ：サムネイルも緑が抜けた見た目', b.corner === 0 && b.green / b.n < 0.002, `緑の残り${b.green}画素`);
  await page.screenshot({ path: path.join(OUT, '2_drag-drop.png') });
  // 元の素材に戻す
  await page.click(`${sel} .thumb[title="person_green.jpg"]`);
  await page.waitForFunction(() => String(window.RIM.values().person?.id).startsWith('repo:'));
  await settle();
}

// ---------- 3. 色のピッカー ----------
{
  await page.click('.colors summary, details summary');
  const before = await stage((root) => ({ main: root.style.getPropertyValue('--c-main'), btn: getComputedStyle(root.querySelector('.btn')).backgroundImage, label: getComputedStyle(root.querySelector('.btn .label')).color }));
  const inputs = await page.$$('#colorInputs input[type=color]');
  await inputs[0].fill('#3db4e6'); // メイン＝水色
  await inputs[1].fill('#f6cf3a'); // アクセント＝黄色
  await settle();
  const after = await stage((root) => ({ main: root.style.getPropertyValue('--c-main'), acc: root.style.getPropertyValue('--c-accent'), btn: getComputedStyle(root.querySelector('.btn')).backgroundImage, cls: root.className, on: root.style.getPropertyValue('--c-on-main') }));
  ok('色：ピッカーを変えるとプレビューの色が変わる', before.main !== after.main && after.main === '#3db4e6' && after.acc === '#f6cf3a' && before.btn !== after.btn, `${before.main}→${after.main}`);
  ok('色：水色のボタンの文字が濃い色になる', after.cls.includes('main-light') && after.on !== '#fff', `文字 ${after.on}`);
  const json = await page.inputValue('#colorJson');
  ok('色：貼りつけ用の文字にも反映される', json.includes('#3db4e6'));
  await page.screenshot({ path: path.join(OUT, '3_colors.png') });
  await page.click('#resetColors');
  await settle();
  const back = await stage((root) => root.style.getPropertyValue('--c-main'));
  ok('色：「元に戻す」で案件の色に戻る', back === before.main, back);
}

// ---------- 4. 行の追加・削除、カードの枚数 ----------
{
  await pickTpl('特典の一覧型');
  const rows = () => stage((root) => root.querySelectorAll('.row').length);
  const formRows = () => page.$$eval('#form .rep-item', (r) => r.length);
  const delOne = async () => page.click('#form .rep-item:last-of-type .rep-head button:has-text("削除")');
  const seq = [];
  while (await formRows() > 3) await delOne();
  seq.push(await rows());
  const delOff = await page.$eval('#form .rep-item .rep-head button:last-child', (b) => b.disabled);
  while (!(await page.$eval('#form .rep-add', (b) => b.disabled))) await page.click('#form .rep-add');
  await settle();
  seq.push(await rows());
  const warn7 = await page.evaluate(() => window.RIM.warns());
  const over7 = await stage((root) => { const c = root.querySelector('.card') || root; return [...root.querySelectorAll('.row')].filter((r) => r.getBoundingClientRect().bottom > c.getBoundingClientRect().bottom + 1).length; });
  await page.screenshot({ path: path.join(OUT, '4_rows-7.png') });
  while (await formRows() > 3) await delOne();
  await settle();
  seq.push(await rows());
  ok('特典の行：3行→7行→3行', seq.join('→') === '3→7→3' && delOff, seq.join('→'));
  ok('特典の行：7行でも枠からはみ出さない', over7 === 0 && warn7.length === 0, `はみ出し${over7}・長すぎ${warn7.length}`);

  await pickTpl('3つの特徴カード型');
  const cards = () => stage((root) => ({ n: root.querySelectorAll('.cd').length, attr: root.getAttribute('data-n-cards'), out: [...root.querySelectorAll('.cd')].filter((c) => { const r = c.getBoundingClientRect(), R = root.getBoundingClientRect(); return r.left < R.left || r.right > R.right; }).length }));
  const cseq = [];
  while (await formRows() > 2) await delOne();
  await settle(); cseq.push(await cards());
  await page.click('#form .rep-add'); await settle(); cseq.push(await cards());
  await page.click('#form .rep-add'); await settle(); cseq.push(await cards());
  const addOff = await page.$eval('#form .rep-add', (b) => b.disabled);
  await page.screenshot({ path: path.join(OUT, '4_cards-4.png') });
  ok('カードの枚数：2・3・4枚', cseq.map((c) => c.n).join('・') === '2・3・4' && cseq.every((c) => String(c.n) === c.attr && c.out === 0) && addOff, cseq.map((c) => c.n).join('・'));
  await delOne(); await settle();
}

// ---------- 5. 人物の位置・大きさ、見出しの文字の大きさ ----------
{
  await pickTpl('告知型');
  const box = () => stage((root) => { const im = root.querySelector('.person, img[data-u]'); const r = im.getBoundingClientRect(), R = root.getBoundingClientRect(); const k = R.width / root.offsetWidth; return { x: (r.left - R.left) / k, y: (r.top - R.top) / k, h: r.height / k }; });
  const b0 = await box();
  const ranges = await page.$$('#form .adj input[type=range]');
  await ranges[0].fill('-120'); await ranges[1].fill('60'); await settle();
  const b1 = await box();
  await ranges[2].fill('0.7'); await settle();
  const b2 = await box();
  ok('人物：左右・上下のスライダーで動く', Math.abs((b1.x - b0.x) + 120) < 2 && Math.abs((b1.y - b0.y) - 60) < 2, `左右${Math.round(b1.x - b0.x)}・上下${Math.round(b1.y - b0.y)}`);
  ok('人物：大きさのスライダーで変わる', Math.abs(b2.h / b0.h - 0.7) < 0.02, `${Math.round(b2.h / b0.h * 100)}%`);
  await page.screenshot({ path: path.join(OUT, '5_person-adjust.png') });
  await page.click('#form .adj-title button');
  await settle();
  const b3 = await box();
  ok('人物：「元に戻す」で戻る', Math.abs(b3.x - b0.x) < 1 && Math.abs(b3.y - b0.y) < 1 && Math.abs(b3.h - b0.h) < 1);

  const fs0 = () => stage((root) => parseFloat(getComputedStyle(root.querySelector('[data-f~="headline"]')).fontSize));
  const f0 = await fs0();
  await page.click('#form .stepper button:has-text("−")'); await page.click('#form .stepper button:has-text("−")'); await settle();
  const f1 = await fs0();
  const shown = await page.textContent('#form .stepper output');
  await page.click('#form .stepper button:has-text("＋")'); await page.click('#form .stepper button:has-text("＋")'); await settle();
  const f2 = await fs0();
  ok('見出しの文字の大きさ：−で小さく、＋で戻る', f1 < f0 * 0.93 && Math.abs(f2 - f0) < 0.5 && shown === '90%', `${f0.toFixed(1)}→${f1.toFixed(1)}→${f2.toFixed(1)}px（表示${shown}）`);
}

// ---------- 6. 切り替えを続けて10回 ----------
{
  // 型ごとにちがう文言を打っておき、切り替えても混ざらない・消えないことを見る
  const MARK = { 告知型: 'こくちの見出し', 特典の一覧型: 'とくてんの見出し', '3つの特徴カード型': 'カードの見出し' };
  for (const [name, text] of Object.entries(MARK)) {
    await pickTpl(name);
    await page.fill('#form .fld[data-path="headline"] input, #form .fld[data-path="headline"] textarea', text);
  }
  const order = ['告知型', '特典の一覧型', '3つの特徴カード型', '特典の一覧型', '告知型', '3つの特徴カード型', '告知型', '特典の一覧型', '3つの特徴カード型', '告知型'];
  let bad = [];
  const errBefore = errors.length;
  for (let i = 0; i < order.length; i++) {
    const name = order[i];
    await pickTpl(name);
    await page.selectOption('#project', { label: 'BIBI' }); // 案件を選び直す
    await page.click('#sizes button');                        // サイズのボタンを押す
    await settle();
    const s = await stage((root) => ({ cls: root.className, text: root.textContent, w: root.offsetWidth, h: root.offsetHeight }));
    const id = Object.keys(NAMES).find((k) => NAMES[k] === name);
    const form = await page.inputValue('#form .fld[data-path="headline"] input, #form .fld[data-path="headline"] textarea');
    const scale = await page.$eval('#stageBox', (b) => b.getBoundingClientRect().width);
    const others = Object.entries(MARK).filter(([n]) => n !== name).map(([, t]) => t);
    if (!s.cls.includes(`tpl-${id}`)) bad.push(`${i + 1}回目：型の見た目がちがう`);
    if (!s.text.includes(MARK[name])) bad.push(`${i + 1}回目：打った文言が消えた`);
    if (others.some((t) => s.text.includes(t) || form.includes(t))) bad.push(`${i + 1}回目：前の型の文言が混ざった`);
    if (form !== MARK[name]) bad.push(`${i + 1}回目：入力欄の中身がちがう`);
    if (s.w !== 1040 || s.h !== (id === 'tokucho-3' ? 1040 : 1300) || scale < 200) bad.push(`${i + 1}回目：大きさがおかしい`);
    const hasImg = await stage((root) => [...root.querySelectorAll('img')].every((im) => im.complete && im.naturalWidth > 0));
    if (!hasImg) bad.push(`${i + 1}回目：画像が出ていない`);
  }
  // 待たずに連打しても壊れないか
  for (const name of ['特典の一覧型', '3つの特徴カード型', '告知型', '特典の一覧型']) await page.click(`#templates .tpl-card:has-text("${name}")`, { noWaitAfter: true });
  await page.waitForFunction(() => window.RIM.S.tpl.def.name === '特典の一覧型');
  await settle();
  const last = await stage((root) => ({ cls: root.className, text: root.textContent }));
  if (!last.cls.includes('tpl-tokuten-list') || !last.text.includes(MARK['特典の一覧型'])) bad.push('連打：最後に押した型になっていない');
  if (errors.length > errBefore) bad.push(`エラー：${errors.slice(errBefore).join(' / ')}`);
  ok('切り替え10回：表示が壊れない・前の型の文言が混ざらない', bad.length === 0, bad.join('、'));
  await page.screenshot({ path: path.join(OUT, '6_after-switching.png') });
}

// ---------- 7. 文言セット ----------
{
  const LOCAL = /\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE);
  const snap = () => page.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    return {
      tpl: window.RIM.S.tpl.id, project: window.RIM.S.project.id, preset: window.RIM.S.preset, sel: document.querySelector('#preset').value,
      headline: (document.querySelector('#form .fld[data-path="headline"] input, #form .fld[data-path="headline"] textarea') || {}).value,
      text: root.textContent, rows: root.querySelectorAll('.row').length, main: root.style.getPropertyValue('--c-main'),
      ttl: [...new Set([...root.querySelectorAll('.ttl')].map((e) => Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10))],
      warns: window.RIM.warns(), notes: window.RIM.S.presetNotes, status: document.querySelector('#status').textContent,
    };
  });
  // URLで開く
  await go('?project=ajisera&preset=5dai-tokuten');
  const a = await snap();
  ok('文言セット：?project=ajisera&preset=5dai-tokuten で、文言が入った状態で出る',
    a.tpl === 'tokuten-list' && a.project === 'ajisera' && a.headline === '**5大特典**プレゼント' && a.rows === 5 && a.text.includes('ズルラク海外物販') && a.text.includes('利益が跳ねる高額商品10選') && a.sel === '5dai-tokuten' && a.notes.length === 0,
    `${a.tpl}・${a.rows}行・見出し「${a.headline}」`);
  ok('文言セット：案件の色（紺×金）で出る・長すぎの注意なし', a.main === '#1b2a5c' && a.warns.length === 0, a.main);
  ok('特典名：全部の行が同じ大きさ（40px以上）', a.ttl.length === 1 && a.ttl[0] >= 40, `${a.ttl.join('・')}px`);
  await page.screenshot({ path: path.join(OUT, '7_preset-url.png') });

  // プルダウンで流し込む
  await go('?project=ajisera');
  const b0 = await snap();
  const opts = await page.$$eval('#preset option', (o) => o.map((x) => `${x.value}=${x.textContent}`));
  await page.selectOption('#preset', '5dai-tokuten');
  await page.waitForFunction(() => window.RIM.S.preset === '5dai-tokuten');
  await settle();
  const b = await snap();
  ok('文言セット：「保存した文言」のプルダウンに出る', opts.some((o) => o.startsWith('5dai-tokuten=')), opts.join(' / '));
  ok('文言セット：プルダウンで選ぶと入力欄に流し込まれる', b0.preset === '' && !b0.text.includes('ズルラク') && b.tpl === 'tokuten-list' && b.headline === '**5大特典**プレゼント' && b.text.includes('ズルラク海外物販') && page.url().includes('preset=5dai-tokuten'), page.url().replace(BASE, ''));

  // 文言を変えて書き出す
  await page.fill('#form .fld[data-path="headline"] input', '**7大特典**を全員に');
  await page.fill('#form .fld[data-path="items.0.title"] input', '書き出しの確認');
  await settle();
  await page.click('#exportPreset');
  await page.waitForFunction(() => !document.querySelector('#presetOut').hidden);
  const shown = await page.inputValue('#presetJson');
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `読めない：${e.message}`);
  let out = null;
  try { out = JSON.parse(shown); } catch (e) { /* 下で×になる */ }
  ok('書き出し：今の入力が文言セットの形になる', !!out && out.template === 'tokuten-list' && out.size === '1040x1300' && out.values.headline === '**7大特典**を全員に' && out.values.items.length === 5 && out.values.items[0].title === '書き出しの確認' && out.values.items[4].desc === 'Shopeeで出品するならコレ！' && out.values.bg === null,
    out ? `${out.template}・${out.values.items.length}行` : 'JSONではない');
  ok('書き出し：クリップボードにコピーされる', clip === shown, clip === shown ? `${shown.length}字` : String(clip).slice(0, 60));
  await page.screenshot({ path: path.join(OUT, '7_preset-export.png') });

  // 書き出したものを別の名前で置く → プルダウンに出て、流し込める
  if (LOCAL && out) {
    const file = path.join(ROOT, 'assets', 'ajisera', 'presets', 'uitest-copy.json');
    const manifest = () => execFileSync('python3', [path.join(ROOT, 'scripts', 'build_manifest.py')], { stdio: 'ignore' });
    try {
      fs.writeFileSync(file, shown);
      manifest();
      await go('?project=ajisera');
      const o2 = await page.$$eval('#preset option', (o) => o.map((x) => x.value));
      await page.selectOption('#preset', 'uitest-copy');
      await page.waitForFunction(() => window.RIM.S.preset === 'uitest-copy');
      await settle();
      const c = await snap();
      ok('書き出したものを別の名前で置く：プルダウンに出て、流し込める', o2.includes('uitest-copy') && o2.includes('5dai-tokuten') && c.headline === '**7大特典**を全員に' && c.text.includes('書き出しの確認') && c.rows === 5 && c.notes.length === 0, o2.filter(Boolean).join('・'));
    } finally {
      fs.rmSync(file, { force: true });
      manifest();
    }
  } else if (out) {
    // 公開先にはファイルを置けないので、書き出したものをそのまま入れ直して確かめる
    await go('?project=ajisera');
    await page.evaluate((p) => window.RIM.applyPreset(p, ''), out);
    await settle();
    const c = await snap();
    ok('書き出したものを入れ直す：同じ内容になる（公開先ではファイルを置かずに確かめる）', c.headline === '**7大特典**を全員に' && c.text.includes('書き出しの確認') && c.rows === 5 && c.notes.length === 0);
  }

  // 素材つきの文言セット・省いた項目・書きまちがい
  await go('?project=bibi');
  await page.evaluate(() => window.RIM.applyPreset({ template: 'kokuchi', values: { bg: 'bg_pink.jpg', person: 'person_green.jpg', headline: '素材つきの確認', day: '3', nai: 'x' }, adjust: { person: { x: -50, y: 10, s: 0.8 }, headline: { scale: 0.9 } }, colors: { main: '#1f6b4a' } }, ''));
  await settle();
  const d = await page.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    const v = window.RIM.values();
    return { bg: v.bg && v.bg.name, person: v.person && v.person.name, kicker: v.kicker, event: v.event, text: root.textContent.replace(/\s+/g, ''), px: root.style.getPropertyValue('--person-x'), main: root.style.getPropertyValue('--c-main'), notes: window.RIM.S.presetNotes, imgs: [...root.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0) };
  });
  ok('文言セット：素材はファイル名で入る・微調整と色の上書きが効く', d.bg === 'bg_pink.jpg' && d.person === 'person_green.jpg' && d.imgs && d.px === '-50px' && d.main === '#1f6b4a', `${d.bg}・${d.person}・人物の左右${d.px}`);
  ok('文言セット：省いた項目は空（見本の文言は入らない）', d.kicker === '' && d.event === '' && !d.text.includes('看護師免許') && d.text.includes('素材つきの確認'), `画像の文字「${d.text.slice(0, 24)}…」`);
  ok('文言セット：型に無い項目は注意が出る', d.notes.some((n) => n.includes('nai')), d.notes.join('／'));
  const nErr = errors.length;
  const bad = await page.evaluate(async () => { await window.RIM.loadPreset('nai-nai').catch((e) => { window.E = e.message; }); return window.E; });
  await page.waitForTimeout(200);
  errors.length = nErr; // わざと出した「読めない」は数えない
  ok('文言セット：無い名前は「読めません」と分かる', /読めません/.test(bad || ''), bad);
}

ok('最後まで、読み込みの失敗・エラーが出ていない', errors.length === 0, errors.slice(0, 5).join(' / '));
await browser.close();
const ng = results.filter((r) => !r.pass);
console.log(`\n${results.length}項目のうち ○${results.length - ng.length}・×${ng.length}（${BASE}）`);
process.exit(ng.length ? 1 : 0);
