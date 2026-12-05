// 画面の操作の確認：ヘッドレスのChromeで、人がやるのと同じクリック・入力・ドラッグをして確かめる。
// 使い方：
//   PW_DIR=/path/to/node_modules/の親 BASE=https://okazeri-gif.github.io/rich-image-maker/ node scripts/uitest.mjs
//   BASE を省くと、リポジトリの写し（一時フォルダ）を自分で配る。そこには「にせのGitHub」も付いていて、
//   画面の「保存」（鍵の登録・案件を作る・ブランドキット・素材・文言セット）まで確かめる。本物のリポジトリには何も書き込まない。
//   BASE を付けたとき（公開先）は、保存の確認はしない（見る・試す・書き出すだけを確かめる）。
// 落ちたファイルと画面の写しは _check/ui/ に置く。

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { startDev, TEST_TOKEN, TEST_CLAUDE_KEY, FAKE_WANT } from './devserver.mjs';

const require = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_check', 'ui');
const dev = process.env.BASE ? null : await startDev();
const BASE = dev ? dev.base : process.env.BASE;
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const ok = (name, pass, note = '') => { results.push({ name, pass }); console.log(`${pass ? '○' : '×'} ${name}${note ? `  … ${note}` : ''}`); };

// 何も保存していない、まっさらなブラウザで開く
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
// 保存の向け先を、にせのGitHubにする（手元のときだけ効く。app/github.js）。鍵は、あとで画面の「設定」から登録する
// Claude の向け先も、にせの Anthropic にする（手元のときだけ効く。app/claude.js）。本物の API は呼ばない
if (dev) await ctx.addInitScript(([api, an]) => { localStorage.setItem('rim.gh', JSON.stringify({ api })); localStorage.setItem('rim.an', JSON.stringify({ api: an })); }, [dev.api, dev.anApi]);
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept().catch(() => {}));
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('requestfailed', (r) => errors.push(`読めない: ${r.url()}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()}: ${r.url()}`); });

// 入力欄（ふつうの欄・文字を飾れる欄のどちらでも）
const FLD = (path) => `#form .fld[data-path="${path}"] :is(input[type=text], textarea, .ed)`;
const val = (path) => page.evaluate((p) => p.split('.').reduce((v, k) => v[k], window.RIM.values()), path);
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
const NAMES = { kokuchi: '告知型', 'tokuten-list': '特典の一覧型', 'tokucho-3': '3つの特徴カード型', 'event-multi': 'イベント告知・2会場型', 'banner-wide': '横長バナー型', 'menu-2x2': 'リッチメニュー 2×2型' };
const SIZES = { kokuchi: [1040, 1300], 'tokuten-list': [1040, 1300], 'tokucho-3': [1040, 1040], 'event-multi': [1040, 1040], 'banner-wide': [1040, 520], 'menu-2x2': [2500, 1686] };
// JPEGの幅と高さ（SOFの印から読む）
const jpegSize = (buf) => {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
};
// ダウンロードのボタンを押して、落ちたファイルを受け取る
const grab = async (sel) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click(sel)]);
  const name = dl.suggestedFilename();
  const file = path.join(OUT, name);
  await dl.saveAs(file);
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('保存しました'));
  return { name, buf: fs.readFileSync(file), status: await page.textContent('#status') };
};

// ---------- 0. まっさらな状態で、案件と素材が最初から選べて、3つの型が描ける ----------
{
  const projects = await page.$$eval('#project option', (o) => o.map((x) => x.textContent));
  ok('案件「BIBI」が最初から選べる', projects.includes('BIBI'), projects.join(','));
  const thumbs = await page.$$eval('#form .picker .thumb:not(.none):not(.add)', (t) => t.map((x) => x.title));
  ok('素材2枚（背景・人物）が最初から出ている', thumbs.includes('bg_pink.jpg') && thumbs.includes('person_green.jpg'), thumbs.join(','));
  for (const [id, name] of Object.entries(NAMES)) {
    await pickTpl(name);
    const info = await stage((root) => ({ w: root.offsetWidth, h: root.offsetHeight, text: root.textContent.replace(/\s+/g, '').length, kids: root.children.length }));
    const warns = await page.evaluate(() => window.RIM.warns());
    ok(`型「${name}」が描ける`, info.w === SIZES[id][0] && info.h === SIZES[id][1] && info.text > 20 && info.kids >= 1 && warns.length === 0, `${info.w}×${info.h}・文字${info.text}字${warns.length ? `・長すぎ ${warns}` : ''}`);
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

// ---------- 1b. JPEGをダウンロード ----------
{
  const png = fs.readdirSync(OUT).filter((f) => /^BIBI_告知型_.*\.png$/.test(f)).map((f) => fs.statSync(path.join(OUT, f)).size).pop();
  const j = await grab('#downloadJpg');
  const sz = jpegSize(j.buf);
  ok('JPEG：ファイルが落ちる（中身がJPEG）', !!sz && j.buf.length > 30000, `${Math.round(j.buf.length / 1000)}KB`);
  ok('JPEG：実寸', !!sz && sz.w === 1040 && sz.h === 1300, sz ? `${sz.w}×${sz.h}` : '');
  ok('JPEG：ファイル名が 案件名_型名_年月日_時分.jpg', /^BIBI_告知型_\d{8}_\d{4}\.jpg$/.test(j.name), j.name);
  ok('JPEG：PNGよりずっと軽い（半分以下・700KB以下）', j.buf.length < png / 2 && j.buf.length < 700000, `PNG ${Math.round(png / 1000)}KB → JPEG ${Math.round(j.buf.length / 1000)}KB`);
  ok('JPEG：画面に重さと画質が出る', /保存しました.*KB・画質\d+/.test(j.status), j.status);
  // 見た目がPNGと同じか：同じ画面を両方で作って、色の差の平均を見る
  const diff = await page.evaluate(async () => {
    const px = async (blob) => { const b = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const a = await px(await window.RIM.makePng()), b = await px((await window.RIM.makeJpeg()).blob);
    let sum = 0, big = 0;
    for (let i = 0; i < a.length; i += 4) { const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; sum += d; if (d > 40) big++; }
    return { mean: sum / (a.length / 4), big: big / (a.length / 4) };
  });
  ok('JPEG：見た目がPNGと変わらない（色の差の平均が255のうち2未満）', diff.mean < 2 && diff.big < 0.001, `平均${diff.mean.toFixed(2)}・大きくちがう画素${(diff.big * 100).toFixed(3)}%`);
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
  // 「素材を入れる」の窓が出る：種類は入れた欄（人物）が最初から選ばれ、名前は自動で付く
  await page.waitForSelector('#intake .in-row');
  const row = await page.evaluate(() => ({ kind: document.querySelector('#intake .in-kind').value, name: document.querySelector('#intake .in-name').firstChild.textContent, save: document.querySelector('#inSave').disabled, note: document.querySelector('#intake .hint').textContent }));
  ok('素材を入れる：窓が出て、種類（人物）が最初から選ばれ、名前が自動で付く', row.kind === 'person' && /^person_\d{8}_1\.jpg$/.test(row.name), `${row.kind}・${row.name}`);
  ok('鍵が無いとき：素材の「保存」は押せず、「設定で鍵を登録すると保存できます」と出る', row.save && row.note.includes('設定で鍵を登録すると保存できます'), row.note.slice(0, 30));
  await page.screenshot({ path: path.join(OUT, '2_intake.png') });
  await page.click('#inTry');
  await page.waitForSelector(`${sel} .thumb .tmp`);
  await page.waitForFunction((s) => { const t = document.querySelector(`${s} .thumb.on`); return t && t.style.backgroundImage.includes('blob:'); }, sel);
  await settle();
  ok('ドラッグ：落とす場所の色が変わる', hot);
  const val = await page.evaluate(() => window.RIM.values().person);
  const badge = await page.$eval(`${sel} .thumb.on .tmp`, (e) => e.textContent);
  ok('保存しないで試す：「未保存」の札つきで選ばれ、すぐ下に「保存」が出る', val && val.id.startsWith('tmp:') && /^person_\d{8}_1\.jpg$/.test(val.name) && badge === '未保存' && await page.isVisible(`${sel} .unsaved-line .save-tmp`), val && val.name);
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

// ---------- 3. ブランドキットの色（保存しないで試す） ----------
{
  await page.click('#kit > summary');
  await page.waitForSelector('#kitParts .kp-opt');
  const before = await stage((root) => ({ main: root.style.getPropertyValue('--c-main'), btn: getComputedStyle(root.querySelector('.btn')).backgroundImage, label: getComputedStyle(root.querySelector('.btn .label')).color }));
  const names = await page.$$eval('#kitColors .kc-name b', (b) => b.map((x) => x.textContent));
  ok('ブランドキット：カラーが日本語の役割名で9つ並ぶ', names.length === 9 && names[0] === '主役の色' && names.includes('金のグラデーション') && names.includes('金のフチ'), names.join('・'));
  await (await page.$('#kitColors .kc[data-k="main"] input[type=color]')).fill('#3db4e6'); // 主役＝水色
  await page.fill('#kitColors .kc[data-k="accent"] .kc-hex', '#f6cf3a'); // アクセント＝黄色（# と6けたを打つ）
  await settle();
  const after = await stage((root) => ({ main: root.style.getPropertyValue('--c-main'), acc: root.style.getPropertyValue('--c-accent'), btn: getComputedStyle(root.querySelector('.btn')).backgroundImage, cls: root.className, on: root.style.getPropertyValue('--c-on-main') }));
  ok('色：見本をクリックして選ぶ・#と6けたを打つ、のどちらでもプレビューの色が変わる', before.main !== after.main && after.main === '#3db4e6' && after.acc === '#f6cf3a' && before.btn !== after.btn, `${before.main}→${after.main}`);
  ok('色：水色のボタンの文字が濃い色になる', after.cls.includes('main-light') && after.on !== '#fff', `文字 ${after.on}`);
  const st = await page.evaluate(() => ({ dirty: !document.querySelector('#kitDirty').hidden, save: document.querySelector('#kitSave').disabled, note: !document.querySelector('.key-note').hidden, hex: document.querySelector('#kitColors .kc[data-k="main"] .kc-hex').value }));
  ok('色：変えると見出しに「未保存」と出る', st.dirty && st.hex === '#3db4e6');
  if (dev) ok('鍵が無いとき：ブランドキットの「保存」は押せず、「設定で鍵を登録すると保存できます」と出る', st.save && st.note);
  await page.screenshot({ path: path.join(OUT, '3_colors.png') });
  await page.click('#kitReset');
  await settle();
  const back = await stage((root) => root.style.getPropertyValue('--c-main'));
  ok('色：「元に戻す」で、最後に保存した色に戻る', back === before.main && await page.$eval('#kitDirty', (e) => e.hidden), back);
  await page.click('#kit > summary');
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
    await page.fill(FLD('headline'), text);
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
    const form = await val('headline');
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
  const snap = () => page.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    return {
      tpl: window.RIM.S.tpl.id, project: window.RIM.S.project.id, preset: window.RIM.S.preset, sel: document.querySelector('#preset').value,
      headline: window.RIM.values().headline, shown: (document.querySelector('#form .fld[data-path="headline"] .ed') || {}).textContent,
      text: root.textContent, em: (root.querySelector('.h1 .em-t') || {}).textContent, rows: root.querySelectorAll('.row').length, main: root.style.getPropertyValue('--c-main'),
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
  ok('文言セット：案件のトンマナ（オレンジ）で出る・長すぎの注意なし', a.main === '#f37226' && a.warns.length === 0, a.main);
  ok('今までの **語** がそのまま強調になり、入力欄には記号が見えない', a.shown === '5大特典プレゼント' && a.em === '5大特典', `入力欄「${a.shown}」・強調「${a.em}」`);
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
  await page.fill(FLD('headline'), '7大特典を全員に');
  await page.evaluate(() => window.RIM.select('headline', 0, 4));
  await page.click('#decoBar [data-k="em"]');
  await page.fill(FLD('items.0.title'), '書き出しの確認');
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
  if (dev && out) {
    const file = path.join(dev.site, 'assets', 'ajisera', 'presets', 'uitest-copy.json');
    const manifest = () => dev.actions();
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

// ---------- 8. 新しい型（イベント告知・横長バナー・リッチメニュー） ----------
{
  await go('?project=bibi');
  // 型4：日程カードの数・空の帯が消える
  await pickTpl('イベント告知・2会場型');
  const ev = () => stage((root) => { const R = root.getBoundingClientRect(); const k = R.width / root.offsetWidth; const b = (s) => { const e = root.querySelector(s); return e && getComputedStyle(e).display !== 'none' ? Math.round((e.getBoundingClientRect().bottom - R.top) / k) : 0; };
    return { n: root.querySelectorAll('.dc').length, hero: Math.round(root.querySelector('.hero').getBoundingClientRect().height / k), notice: b('.notice'), dead: b('.dead'), btn: b('.btn'), sign: b('.sign'), card: Math.round(root.querySelector('.dc').getBoundingClientRect().height / k), num: root.querySelectorAll('.dt .num').length }; });
  const e2 = await ev();
  await page.click('#form .rep-add'); await settle();
  const e3 = await ev();
  const w3 = await page.evaluate(() => window.RIM.warns());
  ok('型4：上の3分の1が写真の帯・日程カード2個→3個・日付の数字が大きくなる', e2.n === 2 && e3.n === 3 && Math.abs(e2.hero - 347) <= 1 && e2.num >= 4 && w3.length === 0, `帯${e2.hero}px・${e2.n}→${e3.n}個`);
  ok('型4：下まで枠の中に収まる（ボタン・署名）', e2.btn > 0 && e2.sign > e2.btn && e2.sign <= 1040, `署名の下 ${e2.sign}px`);
  for (const k of ['noticeLabel', 'noticeTitle', 'noticeDesc', 'deadline', 'sign']) await page.fill(FLD(k), '');
  await settle();
  const e0 = await ev();
  ok('型4：お知らせ・締切・署名を空にすると消えて、日程カードがひろがる', e0.notice === 0 && e0.dead === 0 && e0.sign === 0 && e0.card > e3.card + 60 && e0.btn <= 1040, `カードの高さ ${e3.card}→${e0.card}px`);
  await page.screenshot({ path: path.join(OUT, '8_event-multi.png') });

  // 型5：画像の有無で見出しの置き場が変わる
  await pickTpl('横長バナー型');
  const mid = () => stage((root) => { const R = root.getBoundingClientRect(); const k = R.width / root.offsetWidth; const m = root.querySelector('.h1').getBoundingClientRect(); return { c: Math.round(((m.left + m.right) / 2 - R.left) / k), fs: Math.round(parseFloat(getComputedStyle(root.querySelector('.h1')).fontSize)), num: root.querySelectorAll('.h1 .num').length, band: !!root.querySelector('.band'), foot: !!root.querySelector('.foot') }; });
  const m0 = await mid();
  await page.click('#form .fld[data-path="person"] .thumb[title="person_green.jpg"]');
  await page.waitForFunction(() => !!window.RIM.values().person); await settle();
  const m1 = await mid();
  await page.click('#form .fld[data-path="person"] .thumb.none'); await settle();
  await page.click('#form .fld[data-path="left"] .thumb[title="person_green.jpg"]');
  await page.waitForFunction(() => !!window.RIM.values().left); await settle();
  const m2 = await mid();
  ok('型5：画像なしは見出しが中央・右に人物なら左寄せ・左に画像なら右寄せ', Math.abs(m0.c - 520) <= 2 && m1.c < 420 && m2.c > 620, `見出しの中心 ${m0.c}→${m1.c}→${m2.c}px`);
  ok('型5：見出しの数字がひと回り大きい・帯が出ている', m0.num >= 1 && m0.band && m0.foot, `数字${m0.num}か所・見出し${m0.fs}px`);
  await page.fill(FLD('band'), ''); await page.fill(FLD('bottom'), ''); await settle();
  const m3 = await mid();
  ok('型5：上下の帯を空にすると消える', !m3.band && !m3.foot);
  const jb = await grab('#downloadJpg');
  const sb = jpegSize(jb.buf);
  ok('型5：JPEGが実寸 1040×520', !!sb && sb.w === 1040 && sb.h === 520, sb ? `${sb.w}×${sb.h}・${Math.round(jb.buf.length / 1000)}KB` : '');
  await page.screenshot({ path: path.join(OUT, '8_banner-wide.png') });

  // 型6：ぴったり等分・タップの範囲の表・重さの上限
  await pickTpl('リッチメニュー 2×2型');
  const table = () => page.$$eval('#areasBody tr', (rows) => rows.map((r) => [...r.querySelectorAll('td')].map((c) => Number(c.textContent))));
  const dom = () => stage((root) => { const R = root.getBoundingClientRect(); const k = R.width / root.offsetWidth; return [...root.querySelectorAll('.bt')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round((r.left - R.left) / k), Math.round((r.top - R.top) / k), Math.round(r.width / k), Math.round(r.height / k)]; }); });
  const t4 = await table();
  const want4 = [[0, 562, 1250, 562], [1250, 562, 1250, 562], [0, 1124, 1250, 562], [1250, 1124, 1250, 562]];
  ok('型6：ボタン4つがぴったり等分（境目が中央 x=1250 と、ヘッダーの下からちょうど半分 y=1124）', JSON.stringify(t4) === JSON.stringify(want4), JSON.stringify(t4));
  ok('型6：タップの範囲の表が、画像の上のボタンの位置と合っている', JSON.stringify(t4) === JSON.stringify(await dom()) && await page.isVisible('#areas'));
  const head = await stage((root) => { const R = root.getBoundingClientRect(); const k = R.width / root.offsetWidth; const hb = root.querySelector('.head').getBoundingClientRect(); return { h: Math.round(hb.height / k), fs: [...root.querySelectorAll('.h1,.sub>span,.lb>span,.tt,.rb>span')].map((e) => parseFloat(getComputedStyle(e).fontSize)) }; });
  const minPx = Math.min(...head.fs) * 390 / 2500;
  ok('型6：ヘッダーが上の3分の1（562px）・スマホ幅（390px）に縮めても文字が10px以上', head.h === 562 && minPx >= 10, `いちばん小さい文字 ${minPx.toFixed(1)}px`);
  const rb1 = await stage((root) => { const c = root.querySelectorAll('.card'); return { on: getComputedStyle(root.querySelector('.bt[data-i="0"] .rb')).display, bg0: getComputedStyle(c[0]).backgroundImage, bg1: getComputedStyle(c[1]).backgroundImage }; });
  const cnt = await page.$$eval('#form .counts button', (b) => b.map((x) => x.textContent).join(''));
  ok('型6：ボタンの数は 2・3・4・6個だけ選べる（5個は無い）', cnt === '2個3個4個6個', cnt);
  await page.fill(FLD('ribbon'), ''); await settle();
  const rb0 = await stage((root) => { const c = root.querySelectorAll('.card'); return { rb: root.querySelectorAll('.rb').length, same: getComputedStyle(c[0]).backgroundImage === getComputedStyle(c[1]).backgroundImage }; });
  ok('型6：リボンありは1つ目だけ色が濃い・空にすると、ほかと同じ見た目', rb1.on !== 'none' && rb1.bg0 !== rb1.bg1 && rb0.rb === 0 && rb0.same);
  await page.screenshot({ path: path.join(OUT, '8_menu-2x2.png') });
  const jm = await grab('#downloadJpg');
  const sm = jpegSize(jm.buf);
  ok('型6：JPEGが実寸 2500×1686・LINEの上限1MBに収まる', !!sm && sm.w === 2500 && sm.h === 1686 && jm.buf.length <= 1000000, sm ? `${sm.w}×${sm.h}・${Math.round(jm.buf.length / 1000)}KB` : '');
  ok('型6：収まったかどうかが画面に出る', jm.status.includes('上限1MBに収まりました'), jm.status);
  const pm = await grab('#download');
  ok('型6：PNGが上限を超えるときは「JPEGを使ってください」と出る', pm.buf.length > 1000000 ? pm.status.includes('JPEGを使ってください') : pm.status.includes('収まりました'), pm.status);
  // 2個・6個
  while (await page.$$eval('#form .rep-item', (r) => r.length) > 2) await page.click('#form .rep-item:last-of-type .rep-head button:has-text("削除")');
  await settle();
  const t2 = await table();
  while (!(await page.$eval('#form .rep-add', (b) => b.disabled))) await page.click('#form .rep-add');
  await settle();
  const t6 = await table();
  const tiles = (t) => t.reduce((a, r) => a + r[2] * r[3], 0) === 2500 * 1124 && t.every((r) => r[1] >= 562 && r[0] + r[2] <= 2500 && r[1] + r[3] <= 1686);
  ok('型6：2個（1×2）・6個（2×3）でも、すき間なく並ぶ', t2.length === 2 && t6.length === 6 && tiles(t2) && tiles(t6) && JSON.stringify(t6) === JSON.stringify(await dom()), `2個の幅 ${t2.map((r) => r[2])}／6個の幅 ${t6.slice(0, 3).map((r) => r[2])}`);
  await pickTpl('告知型');
  ok('ほかの型では、タップの範囲の表は出ない', !(await page.isVisible('#areas')));

  // 新しい文言セット4本
  for (const [pj, id, tpl] of [['ajisera', 'setsumeikai-2kaijo', 'event-multi'], ['ajisera', 'kinkyu-banner', 'banner-wide'], ['ajisera', 'richmenu', 'menu-2x2'], ['bibi', 'webinar-kokuchi', 'kokuchi']]) {
    await go(`?project=${pj}&preset=${id}`);
    const r = await page.evaluate(() => { const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root'); return { tpl: window.RIM.S.tpl.id, preset: window.RIM.S.preset, notes: window.RIM.S.presetNotes, warns: window.RIM.warns(), w: root.offsetWidth, h: root.offsetHeight, imgs: [...root.querySelectorAll('img')].length, person: !!window.RIM.values().person }; });
    ok(`文言セット：?project=${pj}&preset=${id} が開く`, r.tpl === tpl && r.preset === id && r.notes.length === 0 && r.warns.length === 0 && r.w === SIZES[tpl][0] && r.h === SIZES[tpl][1] && (id !== 'webinar-kokuchi' || r.person), `${r.tpl}・${r.w}×${r.h}${id === 'webinar-kokuchi' ? `・人物${r.person ? 'あり' : 'なし'}` : ''}`);
    for (const ext of ['png', 'jpg']) {
      const res = await page.evaluate(async (u) => { const x = await fetch(u, { cache: 'no-cache' }); return { ok: x.ok, n: (await x.arrayBuffer()).byteLength, type: x.headers.get('content-type') }; }, `out/${pj}/${id}.${ext}`);
      ok(`できあがりの画像：out/${pj}/${id}.${ext} が受け取れる`, res.ok && res.n > 20000, `${Math.round(res.n / 1000)}KB`);
    }
  }
}

// ---------- 9. 文字の飾り ----------
{
  await go('?project=bibi');
  await pickTpl('3つの特徴カード型');
  const P = 'cards.0.desc';
  const edText = (path) => page.$eval(`#form .fld[data-path="${path}"] .ed`, (e) => e.textContent);
  const press = async (path, a, b, sel) => { await page.evaluate(([p, x, y]) => window.RIM.select(p, x, y), [path, a, b]); await page.click(sel); await settle(); };
  await page.fill(FLD(P), 'あいうえおかきくけこ');
  await press(P, 0, 2, '#decoBar [data-k="em"]');
  await press(P, 2, 4, '#decoBar [data-k="b"]');
  await press(P, 4, 6, '#decoBar [data-k="ul"]');
  await press(P, 6, 8, '#decoColors .sw');
  await press(P, 8, 10, '#decoBar [data-k="size"][data-v="xl"]');
  const v1 = await val(P);
  const d1 = await stage((root) => { const e = root.querySelector('.cd .ds'); const q = (s) => (e.querySelector(s) || {}).textContent; const fs = (s) => parseFloat(getComputedStyle(e.querySelector(s)).fontSize);
    return { em: q('.em-t'), b: q('.b'), ul: q('.ul'), c: q('.c'), sz: q('.sz'), k: fs('.sz') / parseFloat(getComputedStyle(e).fontSize), col: getComputedStyle(e.querySelector('.c')).color, bw: getComputedStyle(e.querySelector('.b')).fontWeight, text: e.textContent }; });
  ok('飾り：強調・太字・下線・色・大きさのボタンが、選んだ文字だけに付く', v1 === '**あい**{太:うえ}__おか__{main:きく}{特大:けこ}', v1);
  ok('飾り：その場で右の画像に出る（強調・太字900・下線・主役の色・特大1.6倍）', d1.em === 'あい' && d1.b === 'うえ' && d1.bw === '900' && d1.ul === 'おか' && d1.c === 'きく' && d1.col === 'rgb(224, 54, 107)' && d1.sz === 'けこ' && Math.abs(d1.k - 1.6) < 0.01, `色 ${d1.col}・大きさ ${d1.k.toFixed(2)}倍`);
  ok('飾り：入力欄にも画像にも記号が見えない', (await edText(P)) === 'あいうえおかきくけこ' && d1.text === 'あいうえおかきくけこ', await edText(P));
  await page.screenshot({ path: path.join(OUT, '9_deco-panel.png') });
  // ほかの色・大きさ（小・大）・もう一度押すと外れる
  await page.evaluate(() => window.RIM.select('cards.0.desc', 6, 8));
  await page.$eval('#decoOther', (i) => { i.value = '#00aa55'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await press(P, 8, 10, '#decoBar [data-k="size"][data-v="s"]');
  await press(P, 0, 2, '#decoBar [data-k="em"]');
  await press(P, 2, 4, '#decoBar [data-k="size"][data-v="l"]');
  const v2 = await val(P);
  ok('飾り：「ほかの色」で自由な色・小／大・もう一度押すと外れる', v2 === 'あい{大:{太:うえ}}__おか__{#00aa55:きく}{小:けこ}', v2);
  await press(P, 2, 4, '#decoBar [data-k="size"][data-v=""]');
  await press(P, 6, 8, '#decoBar [data-k="color"][data-v=""]');
  ok('飾り：「標準」「色を戻す」で、大きさ・色だけ外れる', (await val(P)) === 'あい{太:うえ}__おか__きく{小:けこ}', await val(P));
  // 飾った所の中に打ち足しても記号は出ない・改行できる
  await page.evaluate(() => window.RIM.select('cards.0.desc', 3, 3));
  await page.keyboard.type('ん');
  await page.evaluate(() => window.RIM.select('cards.0.desc', 11, 11)); await page.keyboard.press('Enter'); await page.keyboard.type('さし');
  await settle();
  const v3 = await val(P);
  ok('飾り：飾った文字の中に打ち足せる・Enterで改行できる', v3 === 'あい{太:うんえ}__おか__きく{小:けこ}\n{小:さし}' || v3 === 'あい{太:うんえ}__おか__きく{小:けこ}\nさし', JSON.stringify(v3));
  await press(P, 0, 14, '#decoBar [data-k="clear"]');
  ok('飾り：「飾りを消す」で全部外れる', (await val(P)) === 'あいうんえおかきくけこ\nさし', JSON.stringify(await val(P)));
  // 見出し：型が決めたボタンだけ押せる（3つの特徴カード型の大見出し＝強調・色・大きさ）
  await page.fill(FLD('headline'), '選ばれる3つの理由');
  await page.click(FLD('headline'));
  const dis = await page.$$eval('#decoBar [data-k]', (b) => [...new Set(b.filter((x) => x.disabled).map((x) => x.dataset.k))].join(','));
  await press('headline', 4, 6, '#decoBar [data-k="em"]');
  await press('headline', 7, 9, '#decoBar [data-k="size"][data-v="xl"]');
  await press('headline', 0, 4, '#decoColors .sw');
  const hv = await val('headline');
  const hd = await stage((root) => { const e = root.querySelector('.h1'); return { em: getComputedStyle(e.querySelector('.em-t')).backgroundImage.includes('gradient'), c: getComputedStyle(e.querySelector('.c')).color, sz: !!e.querySelector('.sz'), over: e.scrollWidth > e.clientWidth + 1, right: e.getBoundingClientRect().right <= root.getBoundingClientRect().right + 1 }; });
  ok('飾り（見出し）：型が決めたボタンだけ押せる（太字・下線は押せない）', dis === 'b,ul', `押せない：${dis}`);
  ok('飾り（見出し）：強調・色・特大が付き、はみ出さない', hv === '{main:選ばれる}**3つ**の{特大:理由}' && hd.em && hd.c === 'rgb(224, 54, 107)' && hd.sz && !hd.over && hd.right && (await page.evaluate(() => window.RIM.warns())).length === 0, hv);
  // 飾りつきの文言を2倍の長さにしても、枠に収まる（自動で小さくなる）
  for (const [pj, tpl] of [['bibi', 'tokucho-3'], ['ajisera', 'tokucho-3'], ['ajisera', 'banner-wide'], ['bibi', 'kokuchi']]) {
    await go(`?project=${pj}&t=${tpl}`);
    const r = await page.evaluate(async () => {
      const D = { headline: '{main:選ばれる}**3つ**の{特大:理由}', kicker: '{太:はじめて}でも__安心__して{大:続けられる}', catch: 'まずは**無料**の{特大:説明会}へ', band: '{特大:本日}{#ffe36e:締切！}', bottom: '**1月10日**（土）{大:20:00}スタート／{太:参加無料}', note: '__ZOOM__にて{大:開催}／**参加費無料**', event: '{大:完全}攻略\n**開催**決定' };
      const v = window.RIM.values();
      const twice = (s) => s.split('\n').map((l) => l + l).join('\n');
      for (const k of Object.keys(D)) if (k in v) v[k] = twice(D[k]);
      if (v.cards) v.cards.forEach((c) => { c.desc = twice('スマホ{大:ひとつ}で\n**いつでも**{太:どこでも}\n__学べる__'); });
      window.RIM.buildForm(); window.RIM.draw(); await window.RIM.S.fontsReady;
      const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
      const R = root.getBoundingClientRect();
      const out = [...root.querySelectorAll('[data-fit]')].filter((e) => { const b = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || b.left < R.left - 1 || b.right > R.right + 1 || b.bottom > R.bottom + 1; }).length;
      return { out, warns: window.RIM.warns() };
    });
    await page.screenshot({ path: path.join(OUT, `9_deco-long_${pj}_${tpl}.png`) });
    ok(`飾りつきの文言を2倍の長さにしても、はみ出さない（${pj}・${tpl}）`, r.out === 0, `はみ出し${r.out}か所${r.warns.length ? `・長すぎの注意：${r.warns}` : ''}`);
  }
}

// ---------- 10. トンマナの切り替え・リッチメニューの注意 ----------
{
  await go('?project=bibi&t=tokuten-list');
  await page.fill(FLD('headline'), 'トンマナの確認');
  const look = () => stage((root) => { const cs = (s) => getComputedStyle(root.querySelector(s)); return { h1: root.getAttribute('data-h1'), cap: root.getAttribute('data-cap'), main: root.style.getPropertyValue('--c-main'), font: cs('.h1').fontFamily, ink: cs('.h1 .t-ink').backgroundImage.includes('gradient'), kickerTop: root.querySelector('.kicker').offsetTop, card: cs('.card').borderTopWidth, btn: cs('.btn').backgroundImage, fx: root.querySelectorAll('.t-fx rect, .t-fx .glint').length, arcs: root.querySelectorAll('.t-fx .arc').length, text: root.textContent }; });
  const b = await look();
  await page.selectOption('#project', { label: 'アジセラ' });
  await page.waitForFunction(() => window.RIM.S.project.id === 'ajisera'); await settle();
  const a = await look();
  ok('トンマナ：BIBIは「文字色＋白フチの見出し・明朝・二重線のカード・線と星」', b.h1 === 'glow' && /Serif/.test(b.font) && !b.ink && b.cap === 'pill' && b.card !== '0px' && b.arcs > 0 && b.fx === 0, `${b.h1}・${b.font.split(',')[0]}`);
  ok('トンマナ：案件をアジセラに切り替えると、同じ型・同じ文言のまま「金の立体の見出し・上の帯・白いカード・紙ふぶき」になる', a.h1 === 'gold3d' && a.ink && /Sans/.test(a.font) && a.cap === 'band' && a.kickerTop === 0 && a.card === '0px' && a.fx > 5 && a.arcs === 0 && a.main === '#f37226' && a.btn !== b.btn && a.text.includes('トンマナの確認'), `${a.h1}・${a.font.split(',')[0]}・紙ふぶき${a.fx}個`);
  // どの型でも、同じ案件なら同じ部品の見た目（ボタン・見出しの飾り）になる
  const same = [];
  for (const id of ['kokuchi', 'tokuten-list', 'tokucho-3', 'event-multi']) {
    await pickTpl(NAMES[id]);
    same.push(await stage((root) => `${getComputedStyle(root.querySelector('.t-btn')).backgroundImage}|${getComputedStyle(root.querySelector('.t-h1 .t-ink')).backgroundImage}`));
  }
  ok('トンマナ：型を変えても、ボタンと見出しの飾りは同じ（案件で固定）', new Set(same).size === 1);
  await page.screenshot({ path: path.join(OUT, '10_tone.png') });
  const errs = errors.length;
  await page.selectOption('#project', { label: 'BIBI' }); await settle();
  const back = await stage((root) => root.getAttribute('data-h1'));
  ok('トンマナ：BIBIに戻すと元の見た目に戻る', back === 'glow' && errors.length === errs);

  // リッチメニュー：スマホの幅で9pxを切るほど長いと、その欄に注意が出る（書き出しは止めない）
  await go('?project=ajisera&preset=richmenu');
  const s0 = await page.evaluate(() => window.RIM.small());
  await page.fill(FLD('buttons.1.title'), 'Shopee物販のはじめ方をくわしく見る');
  await settle();
  const s1 = await page.evaluate(() => ({ small: window.RIM.small(), shown: getComputedStyle(document.querySelector('#form .fld[data-path="buttons.1.title"] .warn.small')).display }));
  const px = await stage((root) => parseFloat(getComputedStyle(root.querySelectorAll('.tt')[1]).fontSize) * 390 / 2500);
  const jm = await grab('#downloadJpg');
  ok('型6：ふつうの長さなら注意は出ない', s0.length === 0, s0.join(','));
  ok('型6：スマホの幅（390px）で9pxを切る長さになると、その入力欄に赤い注意が出る・書き出しは止まらない', s1.small.includes('buttons.1.title') && s1.shown === 'block' && px < 9 && jm.buf.length > 50000, `スマホで${px.toFixed(1)}px相当`);
  await page.evaluate(() => window.RIM.applyPreset({ template: 'menu-2x2', values: { headline: '5個の確認', buttons: [1, 2, 3, 4, 5].map((n) => ({ title: `ボタン${n}` })) } }, ''));
  await settle();
  const n5 = await page.evaluate(() => ({ n: window.RIM.values().buttons.length, notes: window.RIM.S.presetNotes }));
  ok('型6：文言セットでボタン5個を渡しても、6個にして注意を出す', n5.n === 6 && n5.notes.some((x) => x.includes('5個→6個')), n5.notes.join('／'));
}

// ---------- 10b. 右の画像を押すと、左の入力欄へ飛ぶ ----------
{
  // 文字の欄ごとに、その欄の文字が出ている所（data-f の先頭がその欄の要素の、最初の1文字の上）
  const textSpots = () => page.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    const flds = [...document.querySelectorAll('#form .fld[data-path]')].filter((f) => f.querySelector(':scope > .ed, :scope > input[type=text], :scope > textarea'));
    return flds.map((f) => {
      const p = f.dataset.path;
      const el = [...root.querySelectorAll('[data-f]')].find((e) => e.getAttribute('data-f').split(' ')[0] === p);
      if (!el) return { p };
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const i = n.nodeValue.search(/\S/);
        if (i < 0 || n.parentElement.closest('[data-f]') !== el) continue;
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) return { p, x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
      return { p };
    });
  });
  const focused = () => page.evaluate(() => document.activeElement?.closest('#form .fld')?.dataset.path || '');
  const jumped = () => page.evaluate(() => [...document.querySelectorAll('#form .fld.jump')].map((e) => e.dataset.path));
  const clickAndRead = async (x, y) => {
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.click(x, y);
    await page.waitForTimeout(60);
    return focused();
  };
  await go('?project=ajisera');
  const tested = [];
  for (const [id, name] of Object.entries(NAMES)) {
    await pickTpl(name);
    const spots = await textSpots();
    const shown = spots.filter((s) => s.x != null);
    const bad = [];
    for (const s of shown) {
      const got = await clickAndRead(s.x, s.y);
      if (got !== s.p) bad.push(`${s.p}→${got || 'なし'}`);
      tested.push(s.p);
    }
    const hidden = spots.filter((s) => s.x == null).map((s) => s.p);
    ok(`入力欄へ飛ぶ：${name}の文字を1つずつ押すと、その欄にカーソルが入る`, shown.length > 0 && !bad.length,
      `${shown.length}欄を確認${bad.length ? `・ちがう：${bad.join(', ')}` : ''}${hidden.length ? `・画像に出ていない欄：${hidden.join(', ')}` : ''}`);
  }
  ok('入力欄へ飛ぶ：くり返しの欄は、押したカードの番号の欄へ（2つ目・3つ目）', tested.some((p) => /\.1\./.test(p)) && tested.some((p) => /\.2\./.test(p)),
    tested.filter((p) => /\.[12]\./.test(p)).slice(0, 8).join(', '));

  // 写真：人物の上（いちばん手前がその写真の所）を押すと、人物を選ぶ欄へ飛んで光る
  await pickTpl(NAMES.kokuchi);
  const pt = await page.evaluate(() => {
    const sh = document.querySelector('#stage').shadowRoot;
    const img = sh.querySelector('[data-img="person"]');
    if (!img) return null;
    const r = img.getBoundingClientRect();
    for (let fy = 0.9; fy > 0.1; fy -= 0.05) for (let fx = 0.3; fx < 0.75; fx += 0.05) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      const els = sh.elementsFromPoint(x, y).filter((e) => e.closest('.ri-root'));
      if (els[0] === img && !els.some((e) => e.closest('[data-f]'))) return { x, y };
    }
    return null;
  });
  if (pt) {
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(60);
    const j = await jumped();
    ok('入力欄へ飛ぶ：人物の写真を押すと、人物を選ぶ欄へ飛んで光る', j.includes('person'), j.join(','));
  } else ok('入力欄へ飛ぶ：人物の写真を押せる所がある', false);

  // 光るのは1.2秒ほどで消える
  await page.waitForTimeout(1300);
  ok('入力欄へ飛ぶ：光るのは1.2秒ほどで消える', (await jumped()).length === 0);

  // 対応する欄が無い所（背景の飾りなど）は、何もしない
  for (const name of [NAMES['tokucho-3'], NAMES['event-multi'], NAMES['banner-wide']]) {
    await pickTpl(name);
    const empty = await page.evaluate(() => {
      const sh = document.querySelector('#stage').shadowRoot;
      const r = sh.querySelector('.ri-root').getBoundingClientRect();
      for (let fy = 0.02; fy < 1; fy += 0.04) for (let fx = 0.02; fx < 1; fx += 0.04) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (sh.elementsFromPoint(x, y).every((e) => !e.closest('.ri-root') || !e.closest('[data-f],[data-img]'))) return { x, y };
      }
      return null;
    });
    if (!empty) continue;
    const errs = errors.length;
    const got = await clickAndRead(empty.x, empty.y);
    ok(`入力欄へ飛ぶ：欄につながらない所（${name}の背景の飾りなど）を押しても、何もしない・エラーも出ない`, !got && !(await jumped()).length && errors.length === errs);
    break;
  }

  // 乗せたとき：指のカーソルとうすい枠が出る。画像の中身（書き出しに使うもの）は何も変わらない
  await pickTpl(NAMES['event-multi']);
  const spots = (await textSpots()).filter((s) => s.x != null);
  const before = await stage((root) => root.outerHTML);
  const png0 = await page.evaluate(async () => { const b = await window.RIM.makePng(); return b.size; });
  await page.mouse.move(spots[0].x, spots[0].y);
  await page.waitForTimeout(120);
  const hv = await page.evaluate(([x, y]) => {
    const t = document.querySelector('#stage').shadowRoot.elementsFromPoint(x, y).find((e) => e.closest('.ri-root'));
    return { box: !document.querySelector('#stageBox .hit').hidden, cursor: getComputedStyle(t).cursor };
  }, [spots[0].x, spots[0].y]);
  const after = await stage((root) => root.outerHTML);
  const png1 = await page.evaluate(async () => { const b = await window.RIM.makePng(); return b.size; });
  ok('入力欄へ飛ぶ：乗せると、指のカーソルとうすい枠が出る', hv.box && hv.cursor === 'pointer', `枠${hv.box ? 'あり' : 'なし'}・カーソル${hv.cursor}`);
  ok('入力欄へ飛ぶ：乗せても、画像の中身と書き出しのPNGは変わらない', before === after && png0 === png1, `PNG ${png0}→${png1}バイト`);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(60);
  ok('入力欄へ飛ぶ：画像から外れると、枠が消える', await page.evaluate(() => document.querySelector('#stageBox .hit').hidden));

  // ブランドキットを開いた状態でも、「3 素材と文言」の欄まで飛ぶ
  await page.click('#kit > summary');
  await page.waitForFunction(() => document.querySelector('#kit').open);
  await page.evaluate(() => { document.querySelector('#panel').scrollTop = 0; });
  const lastSpot = spots[spots.length - 1];
  const got = await clickAndRead(lastSpot.x, lastSpot.y);
  await page.waitForTimeout(900);
  const vis = await page.evaluate((p) => {
    const pr = document.querySelector('#panel').getBoundingClientRect();
    const r = document.querySelector(`#form .fld[data-path="${p}"]`).getBoundingClientRect();
    return r.top >= pr.top && r.bottom <= pr.bottom;
  }, lastSpot.p);
  ok('入力欄へ飛ぶ：ブランドキットを開いていても、その欄が見える所までスクロールしてカーソルが入る', got === lastSpot.p && vis, `${lastSpot.p}`);
  await page.click('#kit > summary');
  await page.screenshot({ path: path.join(OUT, '10b_jump.png') });

  // スマホ・タブレットのタップでも同じ
  const tctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, hasTouch: true, isMobile: false });
  const tp = await tctx.newPage();
  tp.on('pageerror', (e) => errors.push(e.message));
  await tp.goto(`${BASE}?project=ajisera`, { waitUntil: 'networkidle' });
  await tp.evaluate(() => window.RIM.ready);
  await tp.click(`#templates .tpl-card:has-text("${NAMES['tokucho-3']}")`);
  await tp.waitForFunction(() => window.RIM.S.tpl && window.RIM.S.tpl.id === 'tokucho-3');
  await tp.evaluate(() => window.RIM.S.fontsReady);
  const tspot = await tp.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    const el = [...root.querySelectorAll('[data-f]')].find((e) => /\.1\./.test(e.getAttribute('data-f').split(' ')[0]) && e.textContent.trim());
    const r = el.getBoundingClientRect();
    return { p: el.getAttribute('data-f').split(' ')[0], x: r.left + Math.min(r.width / 2, 20), y: r.top + r.height / 2 };
  });
  await tp.touchscreen.tap(tspot.x, tspot.y);
  await tp.waitForTimeout(100);
  const tgot = await tp.evaluate(() => document.activeElement?.closest('#form .fld')?.dataset.path || '');
  ok('入力欄へ飛ぶ：タップでも同じように飛ぶ', tgot === tspot.p, `${tspot.p}→${tgot || 'なし'}`);
  await tctx.close();
}

// ---------- 10c. 告知型の「見出しの寄せ」（左＝今までどおり／中央＝人物写真なし向け） ----------
{
  // 小見出し・飾り線・大見出しの行ごとの、左右の余白（実寸のpx）
  const margins = () => stage((root) => {
    const R = root.getBoundingClientRect();
    const k = R.width / root.offsetWidth;
    const lr = (l, r) => ({ l: Math.round((l - R.left) / k * 10) / 10, r: Math.round((R.right - r) / k * 10) / 10 });
    const textBox = (el) => {
      const rs = [];
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.nodeValue.trim()) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const b of rg.getClientRects()) if (b.width > 0) rs.push(b);
      }
      return rs;
    };
    const out = {};
    const kick = root.querySelector('.kicker');
    if (kick) { const rs = textBox(kick); out.kicker = lr(Math.min(...rs.map((b) => b.left)), Math.max(...rs.map((b) => b.right))); }
    const deco = root.querySelector('svg.deco path');
    if (deco) { const b = deco.getBoundingClientRect(); out.deco = lr(b.left, b.right); }
    // 大見出し：文字の四角を、行（行の高さ）ごとにまとめる
    const h1 = root.querySelector('.h1');
    const lh = parseFloat(getComputedStyle(h1).lineHeight) * k;
    const top = h1.getBoundingClientRect().top;
    const lines = new Map();
    for (const b of textBox(h1)) {
      const i = Math.floor(((b.top + b.bottom) / 2 - top) / lh);
      const L = lines.get(i) || { l: Infinity, r: -Infinity };
      L.l = Math.min(L.l, b.left); L.r = Math.max(L.r, b.right);
      lines.set(i, L);
    }
    out.lines = [...lines.keys()].sort().map((i) => lr(lines.get(i).l, lines.get(i).r));
    // 下線の飾り（.ul の ::after。.ul の箱に付く）の箱と、中の文字の左・右・下との差（px）。左のときと同じなら、ずれていない
    out.ul = [...h1.querySelectorAll('.ul')].map((u) => {
      const rs = textBox(u);
      const b = u.getBoundingClientRect();
      const r1 = (v) => Math.round(v / k * 10) / 10;
      return [r1(b.left - Math.min(...rs.map((x) => x.left))), r1(b.right - Math.max(...rs.map((x) => x.right))), r1(b.bottom - Math.max(...rs.map((x) => x.bottom)))];
    });
    out.cls = [...root.classList].filter((c) => c.startsWith('headAlign-'));
    return out;
  });
  // 下線の付き方が「左」のときと同じ（差1px以内）
  const sameUl = (a, b) => a.length > 0 && a.length === b.length && a.every((x, i) => x.every((v, j) => Math.abs(v - b[i][j]) <= 1));
  const sym = (m) => [m.kicker, m.deco, ...m.lines].filter(Boolean).every((x) => Math.abs(x.l - x.r) <= 2);
  const show = (m) => [m.kicker && `小見出し${m.kicker.l}/${m.kicker.r}`, m.deco && `飾り線${m.deco.l}/${m.deco.r}`, ...m.lines.map((x, i) => `${i + 1}行目${x.l}/${x.r}`)].filter(Boolean).join('・');
  const sel = '#form .fld[data-path="headAlign"] select';

  // 書いていない文言セットは「左」
  await go('?project=bibi&preset=webinar-kokuchi');
  const l0 = await margins();
  ok('見出しの寄せ：書いていない文言セットは「左」（選ぶ欄も「左」）', l0.cls.join() === 'headAlign-left' && (await page.inputValue(sel)) === 'left', l0.cls.join());

  // 12-10-1 は「中央」
  await go('?project=12-jv-fx&preset=12-10-1');
  await page.selectOption(sel, 'left');
  await settle();
  const ulLeft2 = (await margins()).ul;
  await page.selectOption(sel, 'center');
  await settle();
  const c0 = await margins();
  ok('見出しの寄せ：12-10-1 は「中央」で開く', c0.cls.join() === 'headAlign-center' && (await page.inputValue(sel)) === 'center');
  ok('見出しの寄せ：中央で、小見出し・飾り線・大見出しの行ごとの左右の余白が同じ（差2px以内）', sym(c0), show(c0));
  ok('見出しの寄せ：中央で、下線の飾りが文字にぴったり付く（2行）', sameUl(c0.ul, ulLeft2), `中央 ${JSON.stringify(c0.ul)}／左 ${JSON.stringify(ulLeft2)}`);
  ok('見出しの寄せ：文言セットに書き出すと headAlign: "center"', (await page.evaluate(() => window.RIM.presetData().data.values.headAlign)) === 'center');

  // 1行の見出しでも
  await page.evaluate(() => { window.RIM.values().headline = '__元手が増えない**理由**__'; window.RIM.draw(); });
  await settle();
  const c1 = await margins();
  await page.selectOption(sel, 'left');
  await settle();
  const l1 = await margins();
  ok('見出しの寄せ：中央で、大見出しが1行でも左右の余白が同じ・下線の飾りが文字に付く', c1.lines.length === 1 && sym(c1) && sameUl(c1.ul, l1.ul), `${show(c1)}・下線 中央 ${JSON.stringify(c1.ul)}／左 ${JSON.stringify(l1.ul)}`);

  // 画面で選び直せる
  ok('見出しの寄せ：画面で「左」に選び直すと、左に寄る', l1.cls.join() === 'headAlign-left' && l1.lines[0].l < l1.lines[0].r - 10, show(l1));
  await page.selectOption(sel, 'center');
  await settle();

  // 3つのブランドキットで崩れない（見るだけ。保存はしない）
  await go('?project=12-jv-fx&preset=12-10-1');
  for (const pid of ['12-jv-fx', 'ajisera', 'bibi']) {
    if (pid !== '12-jv-fx') {
      await page.selectOption('#project', pid);
      await page.waitForFunction((p) => window.RIM.S.project.id === p, pid);
      // 案件を切り替えると最初の人物が自動で入るので、入り終わってから外す（中央＝人物写真なし向けの見た目を見る）
      await page.waitForFunction(() => !!window.RIM.values().person, null, { timeout: 5000 }).catch(() => {});
      await page.evaluate(() => { window.RIM.values().person = null; window.RIM.buildForm(); window.RIM.draw(); });
      await settle();
    }
    const m = await margins();
    const over = await page.evaluate(() => window.RIM.warns().filter((p) => p === 'kicker' || p === 'headline'));
    ok(`見出しの寄せ：中央のまま、${pid} のブランドキットでも左右の余白が同じ・はみ出さない`, m.cls.join() === 'headAlign-center' && sym(m) && !over.length, show(m));
    await page.locator('#stageBox').screenshot({ path: path.join(OUT, `10c_center_${pid}.png`) });
  }

  // 押すと入力欄へ飛ぶ（中央でも）
  await go('?project=12-jv-fx&preset=12-10-1');
  for (const p of ['kicker', 'headline']) {
    const pt = await stage((root, sel2) => {
      const el = root.querySelector(sel2);
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const i = n.nodeValue.search(/\S/);
        if (i < 0) continue;
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
      return null;
    }, p === 'kicker' ? '.kicker' : '.h1');
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(60);
    const got = await page.evaluate(() => document.activeElement?.closest('#form .fld')?.dataset.path || '');
    ok(`見出しの寄せ：中央でも、${p === 'kicker' ? '小見出し' : '大見出し'}を押すとその欄へ飛ぶ`, got === p, got || 'なし');
  }

  // 人物写真あり＋中央：注意が出る（止めない）。左に戻すと消える
  ok('見出しの寄せ：人物写真なし＋中央では、注意は出ない', !(await page.evaluate(() => window.RIM.warns())).includes('headAlign'));
  // 12-jv-fx には人物の写真が無いので、人物の写真がある案件（アジセラ）に切り替えて入れる
  await page.selectOption('#project', 'ajisera');
  await page.waitForFunction(() => window.RIM.S.project.id === 'ajisera');
  await page.waitForFunction(() => !!window.RIM.values().person); // 案件を切り替えると、最初の人物が自動で入る
  await settle();
  const hasP = await page.evaluate(() => !!window.RIM.values().person);
  const w1 = await page.evaluate(() => window.RIM.warns());
  const msg = await page.locator('#form .fld[data-path="headAlign"] .warn').innerText().catch(() => '');
  ok('見出しの寄せ：人物写真あり＋中央で、注意「人物写真と見出しが重なることがあります」が出る', hasP && w1.includes('headAlign') && msg.includes('人物写真と見出しが重なることがあります'), w1.join(','));
  await page.selectOption(sel, 'left');
  await settle();
  ok('見出しの寄せ：「左」に戻すと、注意は消える', !(await page.evaluate(() => window.RIM.warns())).includes('headAlign'));
}

// ---------- 10d. 上のメニュー・ポップアップ2つ・型の小さな絵 ----------
{
  await go('?project=bibi');
  const nav = await page.$$eval('.top-nav > :not(#keyState)', (els) => els.map((e) => e.textContent.trim()));
  ok('上のメニュー：背景・キャラクター生成｜型とサイズの足し方｜キャラクターを入れる場所｜使い方｜設定 の順に並ぶ', nav.join('｜') === '背景・キャラクター生成｜型とサイズの足し方｜キャラクターを入れる場所｜使い方｜設定', nav.join('｜'));
  // 幅が足りないとき（1200px）：折れてもよいが、重ならない・はみ出さない
  await page.setViewportSize({ width: 1200, height: 900 });
  const lay = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.top h1, .top-nav > *')].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect());
    let hit = 0;
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (r[i].left < r[j].right - 1 && r[j].left < r[i].right - 1 && r[i].top < r[j].bottom - 1 && r[j].top < r[i].bottom - 1) hit++;
    return { hit, out: r.filter((x) => x.left < 0 || x.right > window.innerWidth + 1).length, n: r.length, primary: getComputedStyle(document.querySelector('#openGen')).backgroundColor };
  });
  ok('上のメニュー：幅1200pxでも重ならない・はみ出さない。「背景・キャラクター生成」は塗りのボタン', lay.hit === 0 && lay.out === 0 && lay.n === 7 && lay.primary === 'rgb(31, 36, 48)', `重なり${lay.hit}・はみ出し${lay.out}`);
  await page.setViewportSize({ width: 1500, height: 1000 });

  // 型とサイズの足し方
  await page.click('#openHelpTpl');
  await page.waitForFunction(() => document.querySelectorAll('#helpTplNow tr').length === 6);
  const tp = await page.evaluate(() => ({ t: document.querySelector('#helpTpl').innerText, now: [...document.querySelectorAll('#helpTplNow tr')].map((r) => r.innerText.replace(/\s+/g, ' ')), steps: document.querySelectorAll('#helpTpl .help-steps > li').length, wide: document.querySelector('#helpTpl').classList.contains('wide') }));
  ok('型とサイズの足し方：開く。決めた文（最初の囲み・5つの手順・よく使うサイズ・最後の1行）がそのまま出る',
    tp.wide && tp.steps === 5 && tp.t.includes('型は、この画面からは足せません。Claude が指示書を書いて、Claude Code（CC）が足します。 ゼリがやるのは「手本を渡す」「ファイルを置く」「一言打つ」の3つだけ。') && tp.t.includes('手本から真似するのは「配置・大きさの比・余白」だけ。色や飾りは、案件のブランドキットのものになる。') && tp.t.includes('Cursor のターミナルで CC に「◯◯.md を読んで」と打つ（頭に Claude が言ったモデル名を付ける）。') && tp.t.includes('2500×843') && tp.t.includes('今ある型に別のサイズを足すとき（例：告知型に正方形も）も、同じ流れです。文字の位置を決め直すので、手間は新しい型を1つ足すのとほぼ同じです。'));
  ok('型とサイズの足し方：「今ある型」は、型の一覧とそれぞれのサイズをその場で読んで出す（6つ）', Object.keys(NAMES).every((id) => tp.now.some((r) => r.includes(NAMES[id]) && r.includes(`${SIZES[id][0]}×${SIZES[id][1]}`))), tp.now.join(' / '));
  await page.click('#helpTpl #helpClose');
  const closed1 = !(await page.$('#helpTpl'));
  await page.click('#openHelpTpl'); await page.waitForSelector('#helpTpl'); await page.keyboard.press('Escape');
  ok('型とサイズの足し方：「閉じる」でも Esc でも閉じる', closed1 && !(await page.$('#helpTpl')));

  // キャラクターを入れる場所
  await page.click('#openHelpChar');
  await page.waitForSelector('#helpChar');
  const ch = await page.evaluate(() => ({ t: document.querySelector('#helpChar').innerText, btns: [...document.querySelectorAll('#helpChar [data-go]')].map((b) => `${b.dataset.go}:${b.textContent}`) }));
  ok('キャラクターを入れる場所：開く。決めた文と、4つのボタンが出る',
    ch.t.includes('キャラクター（人物）まわりは3か所あります。全部、今選んでいる案件のものです。') && ch.t.includes('「1 案件」→「ブランドキット」→「6 素材」の「＋ 素材を入れる」。ドラッグでも、貼り付け（⌘＋V）でも入ります。') && ch.t.includes('人物の置き場がない型もあります（そのときは人物の欄が出ません）。') && ch.t.includes('キャラの見た目の説明（銀髪・赤いパーカーなど）は、ブランドキットの「5 絵柄・キャラの説明」に書いておきます。「背景・キャラクター生成」が毎回それを使います。')
    && ch.btns.join('｜') === 'gen:背景・キャラクター生成を開く｜assets:素材の一覧を開く｜pick:素材を選ぶ所へ｜art:絵柄・キャラの説明を開く', ch.btns.join('｜'));
  await page.click('#helpChar #helpClose');
  ok('キャラクターを入れる場所：閉じる', !(await page.$('#helpChar')));
  // 4つのボタン：ポップアップを閉じて、その場所へ飛び、枠を光らせる
  const jumpTo = async (where) => { await page.click('#openHelpChar'); await page.waitForSelector('#helpChar'); await page.click(`#helpChar [data-go="${where}"]`); await page.waitForTimeout(450); };
  const seen = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return { ok: false }; const r = el.getBoundingClientRect(), p = document.querySelector('#panel').getBoundingClientRect(); return { ok: el.offsetWidth > 0 && r.bottom > p.top + 20 && r.top < p.bottom - 20, flash: el.classList.contains('flash') }; }, sel);
  await jumpTo('gen');
  const g1 = await page.evaluate(() => ({ hash: location.hash, gen: !document.querySelector('#gen').hidden, main: document.querySelector('main.main').hidden, modal: !!document.querySelector('.modal-back') }));
  ok('入れる場所①：「背景・キャラクター生成を開く」で、生成の画面が出る（ポップアップは閉じる）', g1.hash === '#gen' && g1.gen && g1.main && !g1.modal);
  await jumpTo('assets');
  const a1 = await seen('#kitSec6');
  const a1s = await page.evaluate(() => ({ kit: document.querySelector('#kit').open, gen: document.querySelector('#gen').hidden, title: document.querySelector('#kitSec6 h4').textContent, hash: location.hash }));
  ok('入れる場所②：「素材の一覧を開く」で、（生成の画面からでも）ブランドキットが開いて「6 素材」が見え、枠が光る', a1.ok && a1.flash && a1s.kit && a1s.gen && a1s.title.includes('素材') && a1s.hash === '', JSON.stringify(a1));
  await jumpTo('pick');
  const p1 = await seen('#form .group');
  ok('入れる場所③：「素材を選ぶ所へ」で、「3 素材と文言」の「素材」が見え、枠が光る', p1.ok && p1.flash && (await page.$eval('#form .group h3', (e) => e.textContent)) === '素材', JSON.stringify(p1));
  await jumpTo('art');
  const r1 = await seen('#kitSec5');
  ok('入れる場所④：「絵柄・キャラの説明を開く」で、ブランドキットの「5 絵柄・キャラの説明」が見え、枠が光る', r1.ok && r1.flash && !!(await page.$('#kitSec5 #kitArt')), JSON.stringify(r1));
  await page.waitForTimeout(2200);
  ok('入れる場所：光る枠は2秒ほどで消える', (await page.$$('.flash')).length === 0);
  await page.click('#kit > summary');

  // 型の小さな絵：今選んでいる案件の色で見える（どの案件でもピンクのまま、ではない）
  const thumbs = async () => { await page.waitForFunction(() => document.querySelectorAll('#templates .th.live').length === 6 && [...document.querySelectorAll('#templates .th-live')].every((x) => x.shadowRoot.querySelector('.ri-root').style.getPropertyValue('--c-main') === window.RIM.S.tone.colors.main)); return page.evaluate(() => ({ main: window.RIM.S.tone.colors.main, live: [...document.querySelectorAll('#templates .th-live')].map((x) => x.shadowRoot.querySelector('.ri-root').style.getPropertyValue('--c-main')), bg: [...document.querySelectorAll('#templates .th')].map((t) => getComputedStyle(t).backgroundImage) })); };
  const tb = await thumbs();
  await go('?project=ajisera');
  const ta = await thumbs();
  ok('型の小さな絵：6つとも、今選んでいる案件の色でその場で描く（BIBI とアジセラで色がちがう。用意の thumb.png は隠す）', tb.main !== ta.main && tb.live.every((c) => c === tb.main) && ta.live.every((c) => c === ta.main) && ta.bg.every((b) => b === 'none'), `BIBI ${tb.main}・アジセラ ${ta.main}`);
  const png0 = await page.evaluate(async () => (await window.RIM.makePng()).size);
  await page.evaluate(() => window.RIM.setColors({ main: '#00aa55' }));
  await page.waitForFunction(() => [...document.querySelectorAll('#templates .th-live')].every((x) => x.shadowRoot.querySelector('.ri-root').style.getPropertyValue('--c-main') === '#00aa55'));
  await go('?project=ajisera');
  ok('型の小さな絵：ブランドキットで色を変えると、小さな絵も変わる。本番の画像（書き出し）は変わらない', png0 === await page.evaluate(async () => (await window.RIM.makePng()).size), `PNG ${png0}バイト`);
}

// ---------- 10e. 背景・キャラクター生成（にせの Anthropic に向けて。本物の API は呼ばない） ----------
if (dev) {
  const an = dev.an;
  const RULE_TEXT = '・文字・ロゴ・数字は入れないでください（文字は、あとで別のツールで正確に載せます）。';
  const outV = () => page.inputValue('#genOut');
  const noteT = () => page.$eval('#genNote', (e) => (e.hidden ? '' : e.innerText));
  const make = async () => { await page.click('#genMake'); await page.waitForFunction(() => !document.querySelector('#genMake').disabled); };
  await go('?project=bibi');
  // 生成の画面へ行って戻っても、元の入力が残っている
  await page.fill(FLD('headline'), '行って戻っても残る見出し');
  await settle();
  await page.click('#openGen');
  await page.waitForFunction(() => location.hash === '#gen' && !document.querySelector('#gen').hidden);
  const in1 = await page.evaluate(() => ({ main: document.querySelector('main.main').hidden, project: document.querySelector('#genProject').value, kind: document.querySelector('#genKinds .on').dataset.k, rows: document.querySelector('#genInput').rows, ph: document.querySelector('#genInput').placeholder, empty: !document.querySelector('#genOutEmpty').hidden && document.querySelector('#genOutBox').hidden }));
  ok('生成：上のメニューから開く。案件は今選んでいるもの・入力欄は8行以上・見本の文字が出ている', in1.main && in1.project === 'bibi' && in1.rows >= 8 && in1.ph.startsWith('例：30代の男の人が、夜の部屋でノートパソコンを見てガッツポーズしてる。') && in1.empty, JSON.stringify(in1).slice(0, 120));
  await page.click('#genBack');
  await page.waitForFunction(() => location.hash === '' && document.querySelector('#gen').hidden);
  await settle();
  const back1 = { v: await val('headline'), shown: await stage((root) => root.textContent.includes('行って戻っても残る見出し')), w: await page.$eval('#stageBox', (b) => b.offsetWidth) };
  await page.click('#openGen');
  await page.waitForFunction(() => location.hash === '#gen');
  await page.goBack();
  await page.waitForFunction(() => location.hash === '' && document.querySelector('#gen').hidden);
  await settle();
  ok('生成：「もどる」でも、ブラウザの「戻る」でも元の画面に戻り、入力中の中身は残っている', back1.v === '行って戻っても残る見出し' && back1.shown && back1.w > 100 && await val('headline') === '行って戻っても残る見出し' && (await page.$eval('#stageBox', (b) => b.offsetWidth)) === back1.w);

  // --- 鍵なし ---
  await page.click('#openGen');
  await page.waitForFunction(() => location.hash === '#gen');
  const RAW = 'えーと、30代の男の人が、夜の部屋でノートパソコンを見てガッツポーズしてる。うれしそうな顔で';
  await page.fill('#genInput', RAW);
  const c0 = an.calls.length;
  await make();
  const o1 = await outV(), n1 = await noteT();
  ok('生成・鍵なし：入れた文をそのまま「描いてほしいもの」に差し込む（Claude は呼ばない）。未登録の案内と「設定を開く」が出る',
    o1.includes(`■ 描いてほしいもの\n${RAW}\n`) && an.calls.length === c0 && n1.includes('Claude の鍵が未登録なので、入れた文をそのまま使いました。設定で登録すると、文を整えてから作ります') && !!(await page.$('#genNote #genOpenSettings')), n1.slice(0, 40));
  ok('生成：できあがりの形（案件名の1行 → 描いてほしいもの → トンマナ → 絵柄・キャラの説明 → 決まり → 大きさ）',
    o1.startsWith('「BIBI」というブランドの画像に使う素材（人物・キャラ）を1枚作ってください。下の決まりを守ってください。') && ['■ 描いてほしいもの', '■ トンマナ（色と雰囲気）', '■ 絵柄・キャラの説明', '■ 決まり（人物・キャラ）', '■ 大きさ（縦横の比）'].every((t, i, a) => o1.includes(t) && (i === 0 || o1.indexOf(a[i - 1]) < o1.indexOf(t))));
  // 種類ごとの決まり（プログラムが足す。手で直していなければ、種類を変えると同じ「描いてほしいもの」で作り直す）
  const byKind = {};
  for (const [k, m] of [['bg'], ['person'], ['scene', 'cut'], ['scene', 'full'], ['deco']]) {
    await page.click(`#genKinds [data-k="${k}"]`);
    if (m) await page.click(`#genModes [data-m="${m}"]`);
    byKind[m ? `${k}-${m}` : k] = await outV();
  }
  const G = '背景は緑一色（#00FF00）';
  ok('生成：決まり「文字・ロゴ・数字は入れない」は、どの種類でも必ず入る', Object.values(byKind).every((t) => t.includes(RULE_TEXT) && t.includes(RAW)));
  ok('生成：決まり「緑の背景」は、人物・切り抜いて使う場面・飾りに必ず入る。背景と、四角い絵のまま使う場面には入らず「端から端まで」が入る',
    [byKind.person, byKind['scene-cut'], byKind.deco].every((t) => t.includes(G)) && [byKind.bg, byKind['scene-full']].every((t) => !t.includes('#00FF00') && t.includes('端から端まで絵で埋めてください')));
  ok('生成：場面のイラスト（切り抜き）は「1人だけ」を外して「主役と小道具をひとかたまりで、まん中に」。どちらの使い方でも「画面やチャートの中の文字も、読めない模様に」',
    !byKind['scene-cut'].includes('1人だけ') && byKind['scene-cut'].includes('主役と小道具をひとかたまりで、まん中に') && byKind['scene-cut'].includes('床や地面も描かないでください') && byKind['scene-cut'].includes('緑色を使わないでください') && byKind['scene-cut'].includes('読めない模様') && byKind['scene-full'].includes('読めない模様') && byKind.person.includes('1人だけ'));
  const modeRow = await page.evaluate(() => { const row = document.querySelector('#genModeRow'); document.querySelector('#genKinds [data-k="scene"]').click(); const shown = !row.hidden; document.querySelector('#genKinds [data-k="person"]').click(); return { shown, hidden: row.hidden, labels: [...document.querySelectorAll('#genModes button')].map((b) => b.textContent) }; });
  ok('生成：「場面のイラスト」のときだけ、切り抜いて使う（緑の背景）／四角い絵のまま使う（背景つき）の切り替えが出る', modeRow.shown && modeRow.hidden && modeRow.labels.join('｜') === '切り抜いて使う（緑の背景）｜四角い絵のまま使う（背景つき）');
  // 大きさ
  const sz = {};
  sz.tpl = await outV();
  await page.selectOption('#genTpl', 'banner-wide'); await page.waitForFunction(() => window.RIM.gen.state().tpl === 'banner-wide'); sz.banner = await outV();
  await page.click('#genSizeModes [data-s="own"]');
  const ratios = await page.$$eval('#genRatios button', (b) => b.map((x) => x.textContent));
  await page.click('#genRatios [data-r="16:9"]'); sz.own = await outV();
  await page.click('#genSizeModes [data-s="tpl"]'); await page.selectOption('#genTpl', 'kokuchi'); await page.waitForFunction(() => window.RIM.gen.state().tpl === 'kokuchi');
  ok('生成・大きさ：「型に合わせる」は型の差し込み口の大きさから比を出す／「自分で選ぶ」は 1:1・4:5・3:4・9:16・4:3・16:9',
    sz.tpl.includes('「告知型」の人物：600×816（縦長。いちばん近い比は 3:4）') && sz.banner.includes('「横長バナー型」の右の人物：360×444') && ratios.join('・') === '1:1・4:5・3:4・9:16・4:3・16:9' && sz.own.includes('・横長（16:9）で作ってください。') && !sz.own.includes('告知型') && (await page.textContent('#genRatioNote')).includes('600×816'));
  // 手で直した文は、種類を変えても勝手に作り直さない
  await page.fill('#genOut', '手で直した文');
  await page.click('#genKinds [data-k="bg"]'); await page.click('#genKinds [data-k="person"]');
  ok('生成：できたプロンプトは手で直せる（手で直したあとは、種類を変えても勝手に書きかえない）', await outV() === '手で直した文');

  // --- 設定：Claude の鍵 ---
  const nErr = errors.length;
  await page.click('#genNote #genOpenSettings');
  await page.waitForSelector('#settings #claudeInput');
  const st0 = await page.evaluate(() => ({ type: document.querySelector('#claudeInput').type, order: !!(document.querySelector('#tokenInput').compareDocumentPosition(document.querySelector('#claudeInput')) & Node.DOCUMENT_POSITION_FOLLOWING), text: document.querySelector('#claudeSec').innerText, clear: document.querySelector('#claudeClear').hidden }));
  ok('設定：GitHub の鍵の下に「Claude の鍵（背景・キャラクター生成で使う）」の欄がある（伏せ字・説明つき）', st0.type === 'password' && st0.order && st0.clear && st0.text.includes('Claude の鍵（背景・キャラクター生成で使う）') && st0.text.includes('鍵は、このブラウザの中だけに置きます。入れた文は、プロンプトを作るときに Anthropic に送られます。'));
  await page.fill('#claudeInput', 'wrong-key');
  await page.click('#claudeSave');
  await page.waitForFunction(() => document.querySelector('#claudeMsg').classList.contains('warnline'));
  const bad = await page.evaluate(() => ({ msg: document.querySelector('#claudeMsg').textContent, saved: localStorage.getItem('rim.claude') }));
  ok('設定：使えない Claude の鍵は登録しない（理由を日本語で出す）', bad.saved === null && bad.msg.includes('Claude の鍵がちがう'), bad.msg);
  await page.fill('#claudeInput', TEST_CLAUDE_KEY);
  await page.click('#claudeSave');
  await page.waitForFunction(() => document.querySelector('#claudeMsg').textContent.includes('登録しました'));
  const good = await page.evaluate(() => ({ saved: localStorage.getItem('rim.claude'), gh: localStorage.getItem('rim.token'), input: document.querySelector('#claudeInput').value, clear: !document.querySelector('#claudeClear').hidden, state: document.querySelector('#claudeState').textContent }));
  const chk = an.calls[an.calls.length - 1];
  ok('設定：使える鍵は、1回だけ軽く呼んで確かめてから、ブラウザの中に GitHub の鍵と別の名前で覚える', good.saved === TEST_CLAUDE_KEY && good.gh === null && good.input === '' && good.clear && good.state.includes('登録済み') && chk.keyOk && chk.body.max_tokens <= 16);
  await page.click('#claudeClear');
  const cleared = await page.evaluate(() => localStorage.getItem('rim.claude'));
  await page.fill('#claudeInput', TEST_CLAUDE_KEY); await page.click('#claudeSave');
  await page.waitForFunction(() => document.querySelector('#claudeMsg').textContent.includes('登録しました'));
  ok('設定：「鍵を消す」で消える（もう一度登録できる）', cleared === null && await page.evaluate(() => !!localStorage.getItem('rim.claude')));
  await page.click('#settingsClose');
  errors.length = nErr; // わざと出した 401 は数えない

  // --- 鍵あり ---
  const INPUT2 = 'あ、えっと、男の人がノートパソコンの前でガッツポーズ、いや両手を上げてる感じで';
  await page.fill('#genInput', INPUT2);
  an.delay = 500;
  const c1 = an.calls.length;
  await page.click('#genMake');
  const busy = await page.$eval('#genMake', (b) => ({ dis: b.disabled, text: b.textContent }));
  await page.evaluate(() => document.querySelector('#genMake').click());
  await page.waitForFunction(() => !document.querySelector('#genMake').disabled);
  an.delay = 0;
  const o2 = await outV();
  const call = an.calls[an.calls.length - 1];
  ok('生成・鍵あり：作っている間は「作っています…」で、二度押しできない（呼ぶのは1回）', busy.dis && busy.text === '作っています…' && an.calls.length === c1 + 1 && await page.textContent('#genMake') === 'プロンプトを作る');
  ok('生成・鍵あり：Claude が整えた文が「描いてほしいもの」に差し込まれる（入れた文そのままではない）', o2.includes(`■ 描いてほしいもの\n${FAKE_WANT}\n`) && !o2.includes(INPUT2) && await noteT() === '');
  ok('生成・鍵あり：決まり（文字を入れない・緑の背景・大きさ・色）は、Claude の文とは別にプログラムが足している', o2.includes(RULE_TEXT) && o2.includes(G) && o2.includes('■ 大きさ（縦横の比）') && o2.includes('・主役の色：') && !FAKE_WANT.includes('緑'));
  ok('生成・鍵あり：ブラウザから直接呼ぶヘッダー・版・モデルを付けて送る。渡すのはシステムの指示＋入れた文＋作るものの種類＋絵柄・キャラの説明',
    call.keyOk && call.browser === 'true' && call.version === '2026-10-21' && call.body.model === 'claude-sonnet-5-5' && call.body.system.includes('音声入力') && call.body.system.includes('見た目の説明に言いかえ') && call.body.messages.length === 1 && call.body.messages[0].content.includes(INPUT2) && call.body.messages[0].content.includes('【作るもの】人物・キャラ') && call.body.messages[0].content.includes('【絵柄・キャラの説明】'), `${call.body.model}・${call.version}`);

  // --- 失敗したとき：理由を1行出して、［入れた文をそのまま使う］。黙って切り替えない ---
  const nErr2 = errors.length;
  const fails = [];
  for (const [f, word] of [
    [{ status: 401, type: 'authentication_error', message: 'invalid x-api-key' }, '鍵がちがう'],
    [{ status: 400, type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' }, '残高'],
    [{ status: 529, type: 'overloaded_error', message: 'Overloaded' }, '混んでいます'],
    [{ status: 401, type: 'authentication_error', message: 'CORS requests are not allowed for this Organization because of its settings' }, 'ブラウザから直接'],
    [null, 'つながりませんでした'],
  ]) {
    await page.fill('#genOut', '前の文');
    if (f) an.fail = f; else await page.route('**/__an/**', (r) => r.abort());
    await make();
    if (!f) await page.unroute('**/__an/**');
    const t = await noteT();
    fails.push({ word, ok: t.includes(word) && !!(await page.$('#genNote.err #genRaw')) && await outV() === '前の文', t });
  }
  ok('生成・失敗：鍵がちがう・残高が無い・混んでいる・ブラウザから呼べない・通信できない、の理由を日本語で出し、［入れた文をそのまま使う］を出す（できた文は黙って書きかえない）', fails.every((x) => x.ok), fails.filter((x) => !x.ok).map((x) => `${x.word}→${x.t}`).join(' / '));
  await page.click('#genRaw');
  ok('生成・失敗：［入れた文をそのまま使う］を押すと、入れた文をそのまま差し込む', (await outV()).includes(`■ 描いてほしいもの\n${INPUT2}\n`) && (await outV()).includes(RULE_TEXT));
  errors.length = nErr2; // わざと出した 401・400・529・通信の失敗は数えない

  // --- コピー・Gemini を開く・作り直す ---
  await page.click('#genCopy');
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  ok('生成：「コピー」で、できたプロンプトがコピーされる', clip === await outV() && await page.textContent('#genCopy') === 'コピーしました');
  const gl = await page.$eval('#genGemini', (a) => ({ href: a.href, target: a.target, text: a.textContent }));
  ok('生成：「Gemini を開く」は https://gemini.google.com/app を新しいタブで開く', gl.href === 'https://gemini.google.com/app' && gl.target === '_blank' && gl.text === 'Gemini を開く');
  const c2 = an.calls.length;
  await page.click('#genRedo'); await page.waitForFunction(() => !document.querySelector('#genMake').disabled);
  ok('生成：「作り直す」で、もう一度 Claude に整えてもらう', an.calls.length === c2 + 1 && (await outV()).includes(FAKE_WANT));

  // --- 最近作ったプロンプト ---
  const hist = await page.evaluate(() => ({ n: document.querySelectorAll('#genHist .gen-hist-item').length, saved: JSON.parse(localStorage.getItem('rim.gen.history')) }));
  const want = hist.saved.find((x) => x.input === RAW);
  await page.fill('#genInput', ''); await page.fill('#genOut', '');
  await page.click(`#genHist .gen-hist-item[data-i="${hist.saved.indexOf(want)}"]`);
  const rest = { input: await page.inputValue('#genInput'), out: await outV() };
  ok('生成：最近作ったプロンプトをブラウザの中に覚えていて、押すと「描いてほしいもの」と「できたプロンプト」に戻せる', hist.n === hist.saved.length && hist.n >= 3 && hist.n <= 10 && !!want && rest.input === RAW && rest.out === want.prompt && rest.out.includes(RULE_TEXT), `${hist.n}件`);
  await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('rim.gen.history')); const more = Array.from({ length: 14 }, (_, i) => ({ ...l[0], ts: l[0].ts + i + 1, prompt: `${l[0].prompt}${i}` })); localStorage.setItem('rim.gen.history', JSON.stringify([...more, ...l])); });
  await page.fill('#genInput', '11件目を足す'); await make();
  ok('生成：覚えるのは直近10件まで', await page.evaluate(() => JSON.parse(localStorage.getItem('rim.gen.history')).length === 10 && document.querySelectorAll('#genHist .gen-hist-item').length === 10 && JSON.parse(localStorage.getItem('rim.gen.history'))[0].input === '11件目を足す'));

  // --- できた絵を入れる（今の「素材を入れる」の窓をそのまま使う） ---
  await page.setInputFiles('#genFile', [{ name: 'Gemini_キャラ.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(ROOT, 'assets/bibi/person_green.jpg')) }]);
  await page.waitForSelector('#intake .in-row');
  const kindSel = await page.$eval('#intake .in-kind', (s) => s.value);
  await page.click('#inTry');
  await page.waitForFunction(() => document.querySelector('#genSay').textContent.includes('入れました'));
  const added = await page.evaluate(() => ({ n: window.RIM.S.session.length, kind: window.RIM.S.session[0].kind, gen: !document.querySelector('#gen').hidden }));
  ok('生成：「＋ 素材を入れる」から、同じ画面のまま素材を入れられる（種類は作るものに合わせて選ばれている・結果もこの画面に出る）', kindSel === 'person' && added.n === 1 && added.kind === 'person' && added.gen);

  // --- 案件を変える・絵柄の説明が空のとき・直接 #gen で開く ---
  const artNote = await page.evaluate(() => ({ none: !!document.querySelector('#genArtNone'), has: !!document.querySelector('#genArt details') }));
  await page.selectOption('#genProject', 'ajisera');
  await page.waitForFunction(() => window.RIM.S.project.id === 'ajisera' && document.querySelector('#project').value === 'ajisera');
  await page.fill('#genInput', '案件を変えたあと'); await make();
  const o3 = await outV();
  ok('生成：案件はこの画面でも変えられる（色・雰囲気・絵柄の説明は、その案件のブランドキットから）', o3.startsWith('「アジセラ」というブランド') && o3.includes(await page.evaluate(() => window.RIM.S.tone.colors.main.toUpperCase())));
  await page.evaluate(() => { window.RIM.S.draft.kit.art = ''; delete window.RIM.S.draft.kit.art; window.RIM.gen.show(); });
  const none = await page.evaluate(() => { const p = document.querySelector('#genArtNone'); return p ? p.innerText : ''; });
  ok('生成：「絵柄・キャラの説明」が空なら、「まだ書いていません。書くとキャラの見た目がそろいます」と［ブランドキットを開く］を出す', none.includes('まだ書いていません。書くとキャラの見た目がそろいます') && none.includes('ブランドキットを開く') && (artNote.none || artNote.has));
  await page.click('#genOpenKit');
  await page.waitForTimeout(450);
  ok('生成：［ブランドキットを開く］で、元の画面の「5 絵柄・キャラの説明」へ飛ぶ', await page.evaluate(() => document.querySelector('#gen').hidden && document.querySelector('#kit').open && document.querySelector('#kitSec5').classList.contains('flash')));
  await go('?project=bibi&t=kokuchi#gen'); // # だけがちがうURLは読み込み直さないので、? の中も変えて開く
  const direct = await page.evaluate(() => ({ gen: !document.querySelector('#gen').hidden, main: document.querySelector('main.main').hidden, hist: document.querySelectorAll('#genHist .gen-hist-item').length, project: document.querySelector('#genProject').value }));
  await page.click('#genBack');
  await page.waitForFunction(() => document.querySelector('#gen').hidden);
  await settle();
  ok('生成：#gen を付けたURLで直接開ける（最近作ったプロンプトは再読み込みしても残る）。「もどる」で元の画面が描けている', direct.gen && direct.main && direct.hist === 10 && direct.project === 'bibi' && (await page.$eval('#stageBox', (b) => b.offsetWidth)) > 100 && await stage((root) => root.offsetWidth === 1040));
  ok('生成：Claude の鍵の値が、画面・最近作ったプロンプト・GitHub へのコミットのどこにも出ていない', !(await page.evaluate((t) => document.documentElement.outerHTML.includes(t) || localStorage.getItem('rim.gen.history').includes(t), TEST_CLAUDE_KEY)) && !JSON.stringify(dev.gh.log).includes(TEST_CLAUDE_KEY) && !JSON.stringify(an.calls).includes(TEST_CLAUDE_KEY));
  await page.evaluate(() => { localStorage.removeItem('rim.claude'); localStorage.removeItem('rim.gen.history'); });
}

// ---------- 11. 保存（にせのGitHubに向けて。本物のリポジトリには書き込まない） ----------
if (dev) {
  const gh = dev.gh;
  const last = () => gh.log[gh.log.length - 1] || { message: '', files: [] };
  const status = () => page.textContent('#status');
  const waitStatus = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#status').textContent), re.source);
  const waitKit = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#kitMsg').textContent), re.source);
  const siteJson = (rel) => JSON.parse(fs.readFileSync(path.join(dev.site, rel), 'utf8'));
  const openKit = async () => { if (!(await page.$eval('#kit', (d) => d.open))) await page.click('#kit > summary'); await page.waitForSelector('#kitParts .kp-opt'); };
  const fileOf = (name, type, buf) => ({ name, mimeType: type, buffer: buf });
  const bgBuf = fs.readFileSync(path.join(ROOT, 'assets/bibi/bg_pink.jpg')), personBuf = fs.readFileSync(path.join(ROOT, 'assets/bibi/person_green.jpg')), pngBuf = fs.readFileSync(path.join(ROOT, 'templates/kokuchi/thumb.png'));
  const LOGO_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 80" width="320" height="80"><rect width="320" height="80" rx="14" fill="#1c3355"/><circle cx="44" cy="40" r="22" fill="#f8d874"/><rect x="84" y="24" width="200" height="12" rx="6" fill="#fff"/><rect x="84" y="46" width="140" height="10" rx="5" fill="#f8d874"/></svg>');

  // --- 鍵が無いとき ---
  await go('?project=bibi');
  const noKey = await page.evaluate(() => ({ preset: document.querySelector('#savePreset').disabled, note: !document.querySelector('#savePresetNote').hidden, state: document.querySelector('#keyState').textContent, exp: !document.querySelector('#exportPreset').disabled }));
  ok('鍵が無いとき：文言セットの「保存」は押せない・「書き出す（コピー）」は使える', noKey.preset && noKey.note && noKey.exp, noKey.state);
  await go('?project=bibi&preset=webinar-kokuchi');
  const noKeyRn = await page.$eval('#renamePreset', (b) => ({ dis: b.disabled, title: b.title }));
  ok('鍵が無いとき：文言セットを選んでいても「名前を変える」は押せない（乗せると案内が出る）', noKeyRn.dis && noKeyRn.title === '設定で鍵を登録すると使えます', noKeyRn.title);
  await go('?project=bibi');
  await page.selectOption('#project', '__new');
  await page.waitForSelector('#askBox');
  const askNew = await page.textContent('#askBox');
  await page.click('#askBox [data-v="null"]');
  ok('鍵が無いとき：新しい案件は作れず、設定を案内する', askNew.includes('設定') && gh.log.length === 0 && await page.$eval('#project', (s) => s.value) === 'bibi');

  // --- 鍵の登録 ---
  await page.click('#openSettings');
  await page.waitForSelector('#settings');
  const how = await page.evaluate(() => ({ link: document.querySelector('#settings .howkey a').href, text: document.querySelector('#settings .howkey').textContent }));
  ok('設定：鍵の作り方（GitHubの画面の名前どおり）と、作る画面へのリンクがある', how.link === 'https://github.com/settings/personal-access-tokens/new' && ['Resource owner', 'Only select repositories', 'Contents', 'Read and write', 'Expiration', 'Generate token'].every((w) => how.text.includes(w)));
  const nErr = errors.length;
  await page.fill('#tokenInput', 'github_pat_machigai');
  await page.click('#tokenSave');
  await page.waitForFunction(() => document.querySelector('#tokenMsg').classList.contains('warnline'));
  const badMsg = await page.textContent('#tokenMsg');
  errors.length = nErr; // わざと出した 401 は数えない
  ok('設定：まちがった鍵は登録されず、理由が出る', badMsg.includes('鍵がまちがっている') && !(await page.evaluate(() => localStorage.getItem('rim.token'))), badMsg);
  await page.fill('#tokenInput', TEST_TOKEN);
  await page.click('#tokenSave');
  await page.waitForFunction(() => document.querySelector('#tokenMsg').textContent.includes('登録しました'));
  await page.screenshot({ path: path.join(OUT, '11_settings.png') });
  await page.click('#settingsClose');
  const keyOn = await page.evaluate(() => ({ on: document.querySelector('#openSettings').classList.contains('on'), preset: document.querySelector('#savePreset').disabled, shown: document.body.innerHTML.includes('github_pat_TEST') }));
  ok('設定：鍵を登録すると「保存」が押せるようになる（鍵の値は画面に出ない）', keyOn.on && !keyOn.preset && !keyOn.shown);
  const rnNone = await page.$eval('#renamePreset', (b) => ({ dis: b.disabled, title: b.title }));
  ok('文言セットを選んでいないとき：「名前を変える」は押せない', rnNone.dis && rnNone.title === '文言セットを選ぶと使えます', rnNone.title);

  // --- 案件を作る ---
  await page.selectOption('#project', '__new');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', '確認スクール');
  await page.click('#askBox [data-v="ok"]');
  await page.waitForFunction(() => window.RIM.S.project.name === '確認スクール');
  await settle();
  const PID = await page.evaluate(() => window.RIM.S.project.id);
  const np = await stage((root) => ({ h1: root.getAttribute('data-h1'), main: root.style.getPropertyValue('--c-main'), btn: root.getAttribute('data-btn') }));
  ok('案件を作る：名前だけで作れる（idは自動の英数字）・BIBIと同じ飾り方と既定の色で始まる', /^[a-z0-9-]+$/.test(PID) && np.h1 === 'glow' && np.btn === 'gloss' && np.main === '#2b4c9b' && last().message === '新しい案件「確認スクール」を作成' && last().files.join() === `assets/${PID}/project.json`, `id ${PID}・${last().message}`);

  // --- ブランドキットの各項目を変えて保存 ---
  await openKit();
  await (await page.$('#kitColors .kc[data-k="main"] input[type=color]')).fill('#0a7d6c');
  await page.fill('#kitColors .kc[data-k="deep"] .kc-hex', '#10243a');
  await (await page.$$('#kitColors .kc[data-k="gold"] input[type=color]'))[1].fill('#ffd76a');
  await page.click('#kitFonts .fp-btn[data-role="display"]');
  const fontList = await page.$$eval('#kitFonts .fp-item', (b) => b.map((x) => ({ name: x.dataset.font, fam: getComputedStyle(x).fontFamily })));
  await page.click('#kitFonts .fp-item[data-font="Dela Gothic One"]');
  await page.waitForFunction(() => window.RIM.S.fonts['Dela Gothic One']);
  for (const [k, v] of [['headline.ground', 'gold3d'], ['text', 'outline'], ['em', 'gold'], ['underline', 'marker'], ['band.top', 'solid'], ['band.cap', 'band'], ['band.foot', 'solid'], ['card.style', 'soft'], ['card.number', 'plain'], ['card.chip', 'solid'], ['button', 'rim'], ['badge', 'seal'], ['bg.style', 'split'], ['bg.ground', 'confetti']]) {
    await page.click(`#kitParts .kp[data-k="${k}"] .kp-opt[data-v="${v}"]`);
  }
  await page.$eval('#kitParts .kp[data-k="card.radius"] input', (i) => { i.value = '30'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.$eval('#kitParts .kp[data-k="bg.density"] input', (i) => { i.value = '1.5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.fill('#kitArt', '緑の地に金の飾り。キャラは白い犬。');
  await settle();
  const partNames = await page.$$eval('#kitParts .kp-lb', (l) => l.map((x) => x.firstChild.textContent));
  const pv = await page.evaluate(() => { const o = [...document.querySelectorAll('#kitParts .kp-opt')]; return { n: o.length, drawn: o.filter((b) => b.querySelector('.pv').shadowRoot.querySelector('.ri-root .m')).length, keys: document.querySelector('#kitParts').textContent.includes('gold3d') }; });
  ok('ブランドキット：フォントは17書体から選べ、名前がその書体の見た目で出る', fontList.length >= 14 && fontList.every((f) => f.fam.includes(f.name)) && fontList.some((f) => f.name === 'Dela Gothic One'), `${fontList.length}書体`);
  ok('ブランドキット：部品の見た目が日本語の項目名と小さな見本で並ぶ（キーの名前は出ない）', partNames.includes('大見出しの飾り（明るい地の上）') && partNames.includes('飾りの濃さ') && partNames.length === 18 && pv.n === pv.drawn && pv.n > 35 && !pv.keys, `${partNames.length}項目・見本${pv.n}個`);
  const live = await stage((root) => ({ h1: root.getAttribute('data-h1'), btn: root.getAttribute('data-btn'), main: root.style.getPropertyValue('--c-main'), font: root.style.getPropertyValue('--t-font-d'), fx: root.querySelectorAll('.t-fx rect').length }));
  const fontOk = await page.evaluate(() => document.fonts.check('900 40px "Dela Gothic One"', '働く時間は半分'));
  ok('ブランドキット：変えた所が、保存の前にその場で右の画像に出る', live.h1 === 'gold3d' && live.btn === 'rim' && live.main === '#0a7d6c' && live.font.includes('Dela Gothic One') && live.fx > 5 && fontOk && !(await page.$eval('#kitDirty', (e) => e.hidden)), `${live.h1}・${live.font}`);
  await page.evaluate(() => document.querySelector('#kit').scrollIntoView());
  await page.screenshot({ path: path.join(OUT, '11_kit.png') });
  const nLog = gh.log.length;
  await page.click('#kitSave');
  await waitKit(/保存しました/);
  const pj = siteJson(`assets/${PID}/project.json`);
  ok('ブランドキット：「保存」で project.json に入る（1回の保存＝1つのコミット・日本語のメッセージ）', gh.log.length === nLog + 1 && last().message === '確認スクール：ブランドキットを保存' && last().files.length === 1 && pj.name === '確認スクール' && pj.tone.colors.main === '#0a7d6c' && pj.tone.colors.deep === '#10243a' && pj.tone.colors.gold[1] === '#ffd76a' && pj.tone.font.display === 'Dela Gothic One' && pj.tone.headline.ground === 'gold3d' && pj.tone.button === 'rim' && pj.tone.card.radius === 30 && pj.tone.bg.density === 1.5 && pj.tone.bg.ground.includes('confetti') && pj.kit.art.includes('白い犬') && await page.$eval('#kitDirty', (e) => e.hidden), last().message);
  // 未保存のまま案件を切り替えようとすると聞く
  await page.fill('#kitArt', '書きかけ');
  await page.selectOption('#project', 'bibi');
  await page.waitForSelector('#askBox');
  const askLeave = await page.textContent('#askBox');
  await page.click('#askBox [data-v="null"]');
  ok('ブランドキット：保存していない変更があるとき、案件を切り替える前に聞く', askLeave.includes('保存していない変更があります') && await page.evaluate(() => window.RIM.S.project.name) === '確認スクール');
  await page.click('#kitReset');
  ok('ブランドキット：「元に戻す」で最後に保存した状態に戻る', (await page.inputValue('#kitArt')).includes('白い犬') && await page.$eval('#kitDirty', (e) => e.hidden));

  // --- 素材を3枚まとめて入れて、種類を選んで保存 ---
  await page.setInputFiles('#kitAssetFile', [fileOf('写真.jpg', 'image/jpeg', bgBuf), fileOf('キャラ.jpg', 'image/jpeg', personBuf), fileOf('しるし.png', 'image/png', pngBuf)]);
  await page.waitForFunction(() => document.querySelectorAll('#intake .in-row').length === 3);
  const kinds0 = await page.$$eval('#intake .in-kind', (s) => s.map((x) => x.value));
  await (await page.$$('#intake .in-kind'))[2].selectOption('logo');
  await page.waitForFunction(() => /^logo_/.test(document.querySelectorAll('#intake .in-name')[2].textContent));
  const names3 = await page.$$eval('#intake .in-name', (n) => n.map((x) => x.firstChild.textContent));
  await page.waitForFunction(() => [...document.querySelectorAll('#intake .in-thumb')].every((t) => t.style.backgroundImage));
  const keyedThumb = await page.evaluate(async () => {
    const u = document.querySelectorAll('#intake .in-thumb')[1].style.backgroundImage.slice(5, -2);
    const bmp = await createImageBitmap(await fetch(u).then((r) => r.blob()));
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    return x.getImageData(0, 0, 1, 1).data[3];
  });
  await page.screenshot({ path: path.join(OUT, '11_intake3.png') });
  ok('素材：3枚まとめて入れると、種類が自動で選ばれ（背景・人物・飾り）、1枚ずつ選び直せる', kinds0.join() === 'bg,person,deco' && /^bg_\d{8}_1\.jpg$/.test(names3[0]) && /^person_\d{8}_1\.jpg$/.test(names3[1]) && /^logo_\d{8}_1\.png$/.test(names3[2]), names3.join('・'));
  ok('素材：緑の背景の人物は、入れた直後のサムネイルが抜けた見た目', keyedThumb === 0);
  const nLog2 = gh.log.length;
  await page.click('#inSave');
  await waitStatus(/3枚を保存しました/);
  const kitList = await page.evaluate(() => ({ assets: [...document.querySelectorAll('#kitAssets .kasset')].map((e) => e.dataset.file), logos: [...document.querySelectorAll('#kitLogos .klogo')].map((e) => e.dataset.file), tags: document.querySelectorAll('#kitAssets .tagx, #kitLogos .tagx').length }));
  const sameBytes = fs.readFileSync(path.join(dev.site, 'assets', PID, names3[1])).equals(personBuf);
  ok('素材：「保存」で案件のフォルダに入る（1つのコミット・保存する画像は元のまま）', gh.log.length === nLog2 + 1 && last().files.length === 3 && last().message === '確認スクール：素材を3枚追加（背景1・人物1・ロゴ1）' && sameBytes && kitList.assets.length === 2 && kitList.logos.length === 1 && kitList.tags === 0, last().message);
  await pickTpl('告知型');
  const picks = await page.$$eval('#form .fld[data-path="bg"] .thumb:not(.none):not(.add)', (t) => t.map((x) => x.title));
  await page.click(`#form .fld[data-path="bg"] .thumb[title="${names3[0]}"]`);
  await page.waitForFunction((n) => (window.RIM.values().bg || {}).name === n, names3[0]);
  await page.click(`#form .fld[data-path="person"] .thumb[title="${names3[1]}"]`);
  await page.waitForFunction((n) => (window.RIM.values().person || {}).name === n, names3[1]);
  await page.click(`#form .fld[data-path="logo"] .thumb[title="${names3[2]}"]`);
  await page.waitForFunction((n) => (window.RIM.values().logo || {}).name === n, names3[2]);
  await settle();
  const used = await stage((root) => ({ bg: getComputedStyle(root.querySelector('.bg')).backgroundImage.includes('blob:'), person: root.querySelector('.pimg').naturalWidth, logo: root.querySelector('.logo').naturalWidth, logoH: root.querySelector('.logo').offsetHeight }));
  ok('素材：保存した瞬間から、その場で型に使える（背景・人物・ロゴ）', picks.includes(names3[0]) && used.bg && used.person > 100 && used.logo > 10 && used.logoH > 20 && used.logoH <= 66, `ロゴの高さ ${used.logoH}px`);
  // 大きすぎる画像は、長い辺を2500pxに縮める
  const big = await page.evaluate(async () => {
    const { prepareFile } = await import('./app/intake.js');
    const c = document.createElement('canvas'); c.width = 3600; c.height = 1200; c.getContext('2d').fillRect(0, 0, 3600, 1200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const r = await prepareFile(new File([blob], 'big.png', { type: 'image/png' }));
    const bmp = await createImageBitmap(r.blob);
    return { w: bmp.width, h: bmp.height, shrunk: r.shrunk, ext: r.ext };
  });
  ok('素材：大きすぎる画像は、長い辺を2500pxに縮めてから保存する', big.w === 2500 && big.h === 833 && big.shrunk && big.ext === 'png', `${big.w}×${big.h}`);

  // --- 貼り付け（Ctrl/⌘＋V）で入れる ---
  await page.evaluate(async (b64) => {
    const blob = await fetch(`data:image/svg+xml;base64,${b64}`).then((r) => r.blob());
    const d = new DataTransfer();
    d.items.add(new File([blob], 'image.svg', { type: 'image/svg+xml' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, LOGO_SVG.toString('base64'));
  await page.waitForSelector('#intake .in-row');
  const pasted = await page.evaluate(() => ({ kind: document.querySelector('#intake .in-kind').value, name: document.querySelector('#intake .in-name').firstChild.textContent }));
  await page.click('#inSave');
  await waitStatus(/1枚を保存しました/);
  ok('素材：貼り付け（Ctrl/⌘＋V）でも入る（SVGのロゴ）', pasted.kind === 'logo' && /^logo_\d{8}_2\.svg$/.test(pasted.name) && last().message === '確認スクール：ロゴの素材を1枚追加' && fs.existsSync(path.join(dev.site, 'assets', PID, pasted.name)), pasted.name);
  // いつも使うロゴの印 → 保存
  await page.click(`#kitLogos .klogo[data-file="${pasted.name}"] .kstar`);
  const starDirty = !(await page.$eval('#kitDirty', (e) => e.hidden));
  await page.click('#kitSave');
  await waitKit(/保存しました/);
  const firstLogo = await page.$eval('#form .fld[data-path="logo"] .thumb:not(.none):not(.add)', (t) => t.title);
  ok('ロゴ：「いつも使うロゴ」の印を付けて保存できる（ロゴを選ぶ欄の先頭に出る）', starDirty && siteJson(`assets/${PID}/project.json`).kit.logo === pasted.name && firstLogo === pasted.name);

  // --- 自分の書体を入れる ---
  const FONT = '/System/Library/Fonts/Supplemental/Impact.ttf';
  let myFont = null;
  if (fs.existsSync(FONT)) {
    await page.setInputFiles('#kitFontFile', FONT);
    await page.waitForSelector('#askBox .modal-input');
    const warnTxt = await page.textContent('#askBox');
    await page.fill('#askBox .modal-input', 'わたしの書体');
    await page.click('#askBox [data-v="ok"]');
    await waitKit(/書体「わたしの書体」を入れました/);
    const pf = siteJson(`assets/${PID}/project.json`);
    myFont = pf.kit.fonts[0];
    ok('書体：自分の書体ファイルを入れると、案件の fonts/ に保存される（使ってよいかの一言が出る）', warnTxt.includes('使ってよい書体か') && /^fonts\/font_\d{8}_1\.ttf$/.test(myFont.file) && fs.existsSync(path.join(dev.site, 'assets', PID, myFont.file)) && last().files.length === 2 && last().message === '確認スクール：書体「わたしの書体」を追加', myFont.file);
    await page.click('#kitFonts .fp-btn[data-role="hero"]');
    const mine = await page.$$eval('#kitFonts .fp-item', (b) => b.map((x) => x.dataset.font));
    await page.click('#kitFonts .fp-item[data-font="わたしの書体"]');
    await page.click('#kitFonts .fp-btn[data-role="display"]');
    await page.click('#kitFonts .fp-item[data-font="わたしの書体"]');
    await page.waitForFunction(() => window.RIM.S.fonts['わたしの書体']);
    await page.fill(FLD('button'), 'RICH IMAGE 2026');
    await settle();
    await page.click('#kitSave');
    await waitKit(/保存しました/);
    const emb = await page.evaluate(async () => {
      const { buildFontCss } = await import('./app/export.js');
      const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
      const css = await buildFontCss(root, window.RIM.S.fontCss);
      return { has: css.includes('font-family:"わたしの書体"') && css.includes('format("truetype")') && css.includes('data:'), loaded: document.fonts.check('900 40px "わたしの書体"', 'RICH'), fam: getComputedStyle(root.querySelector('.btn .label')).fontFamily };
    });
    ok('書体：入れた書体がその案件のプルダウンに出て、画像にも書き出しにも使われる', mine[0] === 'わたしの書体' && emb.has && emb.loaded && emb.fam.includes('わたしの書体'), emb.fam);
  }

  // --- 文言セットを保存・上書き ---
  await page.fill(FLD('headline'), '保存の確認の見出し');
  await settle();
  await page.click('#savePreset');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', '1月の告知');
  await page.click('#askBox [data-v="ok"]');
  await waitStatus(/文言セット「1月の告知」を保存しました/);
  const SID = await page.evaluate(() => window.RIM.S.preset);
  const p1 = siteJson(`assets/${PID}/presets/${SID}.json`);
  const opt1 = await page.$$eval('#preset option', (o) => o.map((x) => x.textContent));
  ok('文言セット：名前（日本語）を付けて保存できる（ファイル名は自動の英数字）・プルダウンにすぐ出る', /^[a-z0-9-]+$/.test(SID) && p1.title === '1月の告知' && p1.template === 'kokuchi' && p1.values.headline === '保存の確認の見出し' && p1.values.bg === names3[0] && p1.values.logo === names3[2] && opt1.some((t) => t.startsWith('1月の告知')) && await page.$eval('#preset', (s) => s.value) === SID && last().message === '確認スクール：文言セット「1月の告知」を保存', `${SID}.json`);
  await page.fill(FLD('headline'), '上書きした見出し');
  await page.click('#savePreset');
  await page.waitForSelector('#askBox .modal-input');
  const preName = await page.inputValue('#askBox .modal-input');
  await page.click('#askBox [data-v="ok"]');
  await page.waitForFunction(() => document.querySelector('#askBox') && document.querySelector('#askBox').textContent.includes('上書きしますか'));
  await page.click('#askBox [data-v="over"]');
  await waitStatus(/文言セット「1月の告知」を保存しました/);
  await page.waitForFunction(() => !document.querySelector('#askBox'));
  ok('文言セット：同じ名前があると「上書きしますか」と聞き、上書きできる', preName === '1月の告知' && last().message === '確認スクール：文言セット「1月の告知」を上書き' && siteJson(`assets/${PID}/presets/${SID}.json`).values.headline === '上書きした見出し' && fs.readdirSync(path.join(dev.site, 'assets', PID, 'presets')).length === 1, last().message);

  // --- 文言セットの名前を変える（title だけ。ファイル名・中身・画面の直しかけは変えない） ---
  await page.fill(FLD('headline'), '2月の見出し');
  await settle();
  await page.click('#savePreset');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', '2月の告知');
  await page.click('#askBox [data-v="ok"]');
  await waitStatus(/文言セット「2月の告知」を保存しました/);
  const SID2 = await page.evaluate(() => window.RIM.S.preset);
  const p2file = path.join(dev.site, 'assets', PID, 'presets', `${SID2}.json`);
  const t0 = fs.readFileSync(p2file, 'utf8');
  await page.fill(FLD('headline'), '直しかけの見出し'); // 未保存の直しかけ
  await settle();
  const n0 = gh.log.length;
  await page.click('#renamePreset');
  await page.waitForSelector('#askBox .modal-input');
  const rnAsk = await page.evaluate(() => ({ v: document.querySelector('#askBox .modal-input').value, h: document.querySelector('#askBox h3').textContent, m: document.querySelector('#askBox .modal-msg').textContent }));
  const NEWN = '12/9 予告3通目・日程2つ';
  await page.fill('#askBox .modal-input', NEWN);
  await page.click('#askBox [data-v="ok"]');
  await waitStatus(/名前を『12\/9 予告3通目・日程2つ』に変えました/);
  const t1 = fs.readFileSync(p2file, 'utf8');
  const rn = await page.evaluate(() => ({ preset: window.RIM.S.preset, sel: document.querySelector('#preset').value, opt: document.querySelector('#preset').selectedOptions[0].textContent, headline: window.RIM.values().headline }));
  ok('名前を変える：窓に今の名前が入っていて、見出しと説明が出る', rnAsk.v === '2月の告知' && rnAsk.h === '文言セットの名前を変える' && rnAsk.m === '『保存した文言』のプルダウンに出る名前です。中身と画像は変わりません。', rnAsk.v);
  ok('名前を変える：ファイルの title だけが変わる（ほかは1文字も同じ・ファイル名も同じ）', t1 === t0.replace('"title": "2月の告知"', `"title": ${JSON.stringify(NEWN)}`) && t1 !== t0 && fs.readdirSync(path.join(dev.site, 'assets', PID, 'presets')).sort().join() === [`${SID}.json`, `${SID2}.json`].sort().join());
  ok('名前を変える：1つのコミット（日本語のメッセージ）', gh.log.length === n0 + 1 && last().message === `確認スクール：文言セットの名前を『2月の告知』→『${NEWN}』に変更` && last().files.length === 1, last().message);
  ok('名前を変える：プルダウンがすぐ新しい名前になり、選んだまま・画面の直しかけも消えない', rn.preset === SID2 && rn.sel === SID2 && rn.opt.startsWith(NEWN) && rn.headline === '直しかけの見出し' && JSON.parse(t1).values.headline === '2月の見出し', rn.opt);
  // 同じ名前・空・前と同じ
  const tryName = async (v) => {
    await page.click('#renamePreset');
    await page.waitForSelector('#askBox .modal-input');
    await page.fill('#askBox .modal-input', v);
    await page.click('#askBox [data-v="ok"]');
    await page.waitForTimeout(200);
    const msg = await page.evaluate(() => (document.querySelector('#askBox') ? document.querySelector('#askBox').textContent : ''));
    if (msg) await page.click('#askBox [data-v="null"]');
    await page.waitForFunction(() => !document.querySelector('#askBox'));
    return msg;
  };
  const n1 = gh.log.length;
  const dupMsg = await tryName('1月の告知');
  const emptyMsg = await tryName('');
  const sameMsg = await tryName(NEWN);
  ok('名前を変える：ほかと同じ名前は保存しないで「同じ名前がもうあります」・空と前と同じは何もしないで閉じる', dupMsg.includes('同じ名前がもうあります。別の名前にしてください。') && emptyMsg === '' && sameMsg === '' && gh.log.length === n1 && fs.readFileSync(p2file, 'utf8') === t1, dupMsg.slice(0, 30));

  // --- 名前を変える：いまの中身を GitHub から読む（別のブラウザで保存した直後でも、古い中身で書き戻さない） ---
  const p2rel = `assets/${PID}/presets/${SID2}.json`;
  // 別のブラウザで保存した直後のまね：にせGitHubの中だけ新しい中身（全角・絵文字入り）。公開ページ（写しのフォルダ）とこのブラウザの覚えは t1 のまま
  const remote = t1.replace(`"title": ${JSON.stringify(NEWN)}`, '"title": "Chromeで付けた名前"').replace('"headline": "2月の見出し"', '"headline": "別のブラウザで直した見出し🎉　全角スペース"');
  gh.remote.set(p2rel, remote);
  const pubNow = await page.evaluate(async (u) => (await fetch(u, { cache: 'no-store' })).text(), p2rel);
  const n2 = gh.log.length;
  await page.click('#renamePreset');
  await page.waitForSelector('#askBox .modal-input');
  const rnAsk2 = await page.$eval('#askBox .modal-input', (e) => e.value);
  const NEWN2 = '１２／１０ 案内🌸・全角の名前';
  await page.fill('#askBox .modal-input', NEWN2);
  await page.click('#askBox [data-v="ok"]');
  await waitStatus(/に変えました/);
  const t2 = fs.readFileSync(p2file, 'utf8');
  const expect2 = remote.replace('"title": "Chromeで付けた名前"', `"title": ${JSON.stringify(NEWN2)}`);
  ok('名前を変える（GitHubから読む）：別のブラウザで保存した直後でも「新しい中身＋新しい名前」になる（公開ページ・ブラウザの覚えの古い中身に戻らない）', pubNow === t1 && remote !== t1 && t2 === expect2 && JSON.parse(t2).values.headline === '別のブラウザで直した見出し🎉　全角スペース' && rnAsk2 === 'Chromeで付けた名前' && gh.log.length === n2 + 1 && gh.calls.includes(`GET contents/${p2rel}`), rnAsk2);
  const strip = (t) => { const d = JSON.parse(t); delete d.title; return JSON.stringify(d); };
  ok('名前を変える（GitHubから読む）：全角・絵文字入りでも、title 以外は1文字も変わらない（文字化けしない）', t2.length - remote.length === NEWN2.length - 'Chromeで付けた名前'.length && strip(t2) === strip(remote) && JSON.parse(t2).title === NEWN2 && t2.replace(JSON.stringify(NEWN2), '') === remote.replace('"Chromeで付けた名前"', ''));
  // GitHub から読めないとき：保存しない・日本語の案内・ファイルはそのまま
  const eRead = errors.length;
  gh.failContents = 1;
  const n3 = gh.log.length, c3 = gh.calls.length;
  await page.click('#renamePreset');
  await waitStatus(/いまの中身を読めませんでした/);
  const failRead = await page.evaluate(() => ({ msg: document.querySelector('#status').textContent, err: document.querySelector('#status').classList.contains('err'), ask: !!document.querySelector('#askBox') }));
  ok('名前を変える（GitHubから読めない）：保存しない（コミットが増えない）・日本語の案内が出る・ファイルは元のまま', failRead.msg === 'いまの中身を読めませんでした。少し待ってからもう一度押してください。' && failRead.err && !failRead.ask && gh.log.length === n3 && !gh.calls.slice(c3).some((c) => c.startsWith('POST') || c.startsWith('PATCH')) && fs.readFileSync(p2file, 'utf8') === t2, failRead.msg);
  // 鍵が切れているとき：保存しない・鍵の案内
  await page.evaluate(() => localStorage.setItem('rim.token', 'github_pat_EXPIRED'));
  const n4 = gh.log.length;
  await page.click('#renamePreset');
  await waitStatus(/鍵がまちがっているか、期限が切れています/);
  const failAuth = await page.evaluate(() => !!document.querySelector('#askBox'));
  await page.evaluate((t) => localStorage.setItem('rim.token', t), TEST_TOKEN);
  ok('名前を変える（鍵が切れている）：保存しない・「鍵がまちがっているか、期限が切れています」と出る', !failAuth && gh.log.length === n4 && fs.readFileSync(p2file, 'utf8') === t2);
  // ファイルが無いとき（GitHub に無い）：保存しない
  fs.renameSync(p2file, `${p2file}.bak`);
  const n5 = gh.log.length;
  await page.evaluate(() => { document.querySelector('#status').textContent = ''; });
  await page.click('#renamePreset');
  await waitStatus(/いまの中身を読めませんでした/);
  fs.renameSync(`${p2file}.bak`, p2file);
  ok('名前を変える（ファイルが無い）：保存しない・日本語の案内が出る', gh.log.length === n5 && !(await page.evaluate(() => !!document.querySelector('#askBox'))));
  ok('名前を変える：鍵の値が、画面・コミット・ファイル・コンソールのどこにも出ていない', !(await page.evaluate((t) => document.documentElement.innerText.includes(t) || document.documentElement.outerHTML.includes(t), TEST_TOKEN)) && !JSON.stringify(gh.log).includes(TEST_TOKEN) && !t2.includes(TEST_TOKEN) && !errors.join('\n').includes(TEST_TOKEN));
  errors.length = eRead; // わざと出した 500・401・404 は数えない
  // あとのテスト（再読み込み・out/ の画像）のために、もう一度「別のブラウザで見出しを戻した」まねをして、名前を前に戻す → ファイルは t1 と1文字も同じに戻る
  gh.remote.set(p2rel, t2.replace('"headline": "別のブラウザで直した見出し🎉　全角スペース"', '"headline": "2月の見出し"'));
  await page.click('#renamePreset');
  await page.waitForSelector('#askBox .modal-input');
  await page.fill('#askBox .modal-input', NEWN);
  await page.click('#askBox [data-v="ok"]');
  await waitStatus(/名前を『12\/9 予告3通目・日程2つ』に変えました/);
  ok('名前を変える（GitHubから読む）：もう一度別のブラウザで直したあとに名前を戻すと、ファイルは最初と1文字も同じに戻る', fs.readFileSync(p2file, 'utf8') === t1 && !gh.remote.has(p2rel));
  await page.selectOption('#preset', SID);
  await page.waitForFunction((id) => window.RIM.S.preset === id && window.RIM.values().headline === '上書きした見出し', SID);

  // --- 書き込みの失敗から、もう一度試す ---
  const patches = () => gh.calls.filter((c) => c.startsWith('PATCH')).length;
  gh.failPatch = 1;
  let p0 = patches(), l0 = gh.log.length, e0 = errors.length;
  await page.fill('#kitArt', '緑の地に金の飾り。キャラは白い犬。1回目の失敗のあと。');
  await page.click('#kitSave');
  await waitKit(/保存しました/);
  ok('保存：同じ時刻にほかのpushがあって書き込めなくても、最新を読み直してもう一度試し、保存できる', patches() === p0 + 2 && gh.log.length === l0 + 1 && siteJson(`assets/${PID}/project.json`).kit.art.includes('1回目の失敗'), `書き込み ${patches() - p0}回`);
  gh.failPatch = 2; p0 = patches(); l0 = gh.log.length;
  await page.fill('#kitArt', '緑の地に金の飾り。キャラは白い犬。2回つづけて失敗。');
  await page.click('#kitSave');
  await page.waitForFunction(() => document.querySelector('#kitMsg').classList.contains('err'));
  const failMsg = await page.textContent('#kitMsg');
  const stillDirty = !(await page.$eval('#kitDirty', (e) => e.hidden));
  await page.click('#kitSave');
  await waitKit(/保存しました/);
  errors.length = e0; // わざと出した 422 は数えない
  ok('保存：2回つづけて失敗したら「保存できませんでした。もう一度押してください」と出て、未保存のまま残る → もう一度押すと保存できる', failMsg === '保存できませんでした。もう一度押してください。' && stillDirty && patches() === p0 + 3 && gh.log.length === l0 + 1 && siteJson(`assets/${PID}/project.json`).kit.art.includes('2回つづけて'), failMsg);

  // --- 消す（使っている文言セットがあるときの確認） ---
  await page.click(`#kitAssets .kasset[data-file="${names3[0]}"] .kdel`);
  await page.waitForSelector('#askBox');
  const askDel = await page.textContent('#askBox');
  await page.click('#askBox [data-v="null"]');
  const kept = fs.existsSync(path.join(dev.site, 'assets', PID, names3[0]));
  ok('消す：使っている文言セットがあると、どの文言セットかを出して聞く（やめると消えない）', askDel.includes('1月の告知') && askDel.includes('使われています') && kept, askDel.slice(0, 40));
  await page.click(`#kitAssets .kasset[data-file="${names3[1]}"] .kdel`);
  await page.waitForSelector('#askBox');
  await page.click('#askBox [data-v="del"]');
  await waitStatus(/素材を消しました/);
  await settle();
  const afterDel = await page.evaluate((n) => ({ list: [...document.querySelectorAll('#kitAssets .kasset')].map((e) => e.dataset.file), person: window.RIM.values().person, pick: !!document.querySelector(`#form .thumb[title="${n}"]`) }), names3[1]);
  ok('消す：「消す」でフォルダから消え、一覧・選ぶ欄・画像からも外れる', !fs.existsSync(path.join(dev.site, 'assets', PID, names3[1])) && !afterDel.list.includes(names3[1]) && afterDel.person === null && !afterDel.pick && last().message === '確認スクール：人物の素材を1枚削除', last().message);

  // --- 保存しないで試した素材を、あとから保存 ---
  await page.setInputFiles('#form .fld[data-path="person"] .thumb.add input', [fileOf('person_あとで.jpg', 'image/jpeg', personBuf)]);
  await page.waitForSelector('#intake .in-row');
  await page.click('#inTry');
  await page.waitForFunction(() => String((window.RIM.values().person || {}).id).startsWith('tmp:'));
  const tmpName = await page.evaluate(() => window.RIM.values().person.name);
  const tmpTag = await page.$$eval('#kitAssets .tagx', (t) => t.length);
  await page.click('#form .fld[data-path="person"] .save-tmp');
  await waitStatus(/1枚を保存しました/);
  const savedTmp = await page.evaluate(() => ({ v: window.RIM.values().person, tags: document.querySelectorAll('#kitAssets .tagx, #form .thumb .tmp').length }));
  ok('素材：「保存しないで試す」の素材は「未保存」の札つき → その場の「保存」で保存でき、選んだまま切り替わる', tmpTag === 1 && savedTmp.v.id === `repo:${PID}/${tmpName}` && savedTmp.tags === 0 && fs.existsSync(path.join(dev.site, 'assets', PID, tmpName)), tmpName);

  // --- 再読み込みしても全部残る（公開ページの更新を待たない＝一覧はまだ古い） ---
  const look = async () => page.evaluate(() => {
    const root = document.querySelector('#stage').shadowRoot.querySelector('.ri-root');
    const P = window.RIM.S.project;
    return { name: P.name, main: root.style.getPropertyValue('--c-main'), h1: root.getAttribute('data-h1'), font: root.style.getPropertyValue('--t-font-d'), headline: window.RIM.values().headline, bg: (window.RIM.values().bg || {}).name, logo: (window.RIM.values().logo || {}).name,
      imgs: [...root.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0), assets: P.assets.map((a) => a.file).sort(), copies: window.RIM.R.saved.length, blob: P.assets.filter((a) => a.blob).length, thumbs: P.assets.filter((a) => a.thumb).length,
      art: (P.kit || {}).art, star: (P.kit || {}).logo, preset: window.RIM.S.preset, opts: [...document.querySelectorAll('#project option')].map((o) => o.textContent), key: !document.querySelector('#savePreset').disabled, notes: window.RIM.S.presetNotes };
  });
  const inManifest = () => JSON.parse(fs.readFileSync(path.join(dev.site, 'assets/manifest.json'), 'utf8')).projects.some((p) => p.id === PID);
  const before = inManifest();
  await go(`?project=${PID}&preset=${SID}`);
  const r1 = await look();
  const wantAssets = [names3[0], names3[2], pasted.name, tmpName].sort();
  const same = (r) => r.name === '確認スクール' && r.main === '#0a7d6c' && r.h1 === 'gold3d' && r.headline === '上書きした見出し' && r.bg === names3[0] && r.logo === names3[2] && r.imgs && r.assets.join() === wantAssets.join() && r.art.includes('2回つづけて') && r.star === pasted.name && r.preset === SID && r.notes.length === 0 && r.key && (!myFont || r.font.includes('わたしの書体'));
  ok('再読み込み：公開ページの更新を待たずに、案件・ブランドキット・素材・文言セットが全部残っている（鍵も覚えている）', !before && same(r1) && r1.copies > 0 && r1.blob === 4, `手元の写し${r1.copies}件`);
  if (myFont) ok('再読み込み：自分で入れた書体も、そのまま使われている', await page.evaluate(() => document.fonts.check('900 40px "わたしの書体"', 'RICH')));
  const png1 = await page.evaluate(async () => { const b = await window.RIM.makePng(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); });
  await page.screenshot({ path: path.join(OUT, '11_reload.png') });
  // 公開ページの更新が終わる（＝Actions が一覧を作り直した）と、写しではなく本物を使う
  dev.actions();
  await go(`?project=${PID}&preset=${SID}`);
  const r2 = await look();
  ok('公開ページの更新が終わったら、写しを捨てて本物を使う（見た目は同じ）', inManifest() && same(r2) && r2.copies === 0 && r2.blob === 0 && r2.thumbs >= 3, `手元の写し${r2.copies}件・サムネイル${r2.thumbs}枚`);
  // Actions が作る out/ の画像と、画面の画像が同じ見た目（自分で入れた書体・ロゴ・保存した素材こみ）
  let rendered = '';
  try { rendered = execFileSync('node', [path.join(dev.site, 'scripts', 'render_presets.mjs')], { env: { ...process.env }, encoding: 'utf8' }); } catch (e) { rendered = `${e.stdout || ''}${e.stderr || ''}`; }
  const outPng = path.join(dev.site, 'out', PID, `${SID}.png`);
  if (fs.existsSync(outPng)) {
    // 比べる2枚を _check/ui/ に残す（ちがったときに目で見られるように）
    fs.copyFileSync(outPng, path.join(OUT, '11_out.png'));
    fs.writeFileSync(path.join(OUT, '11_page.png'), Buffer.from(png1.split(',')[1], 'base64'));
    const diff = await page.evaluate(async ([a, b]) => {
      const px = async (u) => { const bmp = await createImageBitmap(await fetch(u).then((r) => r.blob())); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
      const A = await px(a), B = await px(b);
      if (A.length !== B.length) return { mean: 999, big: 1 };
      let sum = 0, big = 0;
      for (let i = 0; i < A.length; i += 4) { const d = (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])) / 3; sum += d; if (d > 40) big++; }
      return { mean: sum / (A.length / 4), big: big / (A.length / 4) };
    }, [png1, `data:image/png;base64,${fs.readFileSync(outPng).toString('base64')}`]);
    ok('できあがりの画像（Actionsが作る out/）が、画面の画像と同じ見た目（保存した素材・ロゴ・自分で入れた書体こみ）', diff.mean < 0.5 && diff.big < 0.001, `色の差の平均${diff.mean.toFixed(3)}・大きくちがう画素${(diff.big * 100).toFixed(3)}%`);
  } else ok('できあがりの画像（Actionsが作る out/）が作られる', false, rendered.split('\n').filter((l) => l.startsWith('×')).join(' / ').slice(0, 300));
  // 名前を変えた文言セット：再読み込みしても新しい名前・同じリンクで同じ中身。名前だけ変えても out/ の画像は作り直さない
  await go(`?project=${PID}&preset=${SID2}`);
  const rr = await page.evaluate(() => ({ preset: window.RIM.S.preset, opt: document.querySelector('#preset').selectedOptions[0].textContent, headline: window.RIM.values().headline, notes: window.RIM.S.presetNotes }));
  ok('名前を変える：再読み込みしても新しい名前のまま・?project=…&preset=（前と同じid）で前と同じ中身が開く', rr.preset === SID2 && rr.opt.startsWith('12/9 予告3通目・日程2つ') && rr.headline === '2月の見出し' && rr.notes.length === 0, rr.opt);
  const p2site = path.join(dev.site, 'assets', PID, 'presets', `${SID2}.json`);
  const out2 = path.join(dev.site, 'out', PID, `${SID2}.png`);
  const m0 = fs.existsSync(out2) ? fs.statSync(out2).mtimeMs : 0;
  fs.writeFileSync(p2site, fs.readFileSync(p2site, 'utf8').replace('"title": "12/9 予告3通目・日程2つ"', '"title": "名前だけ変えた"'));
  let again = '';
  try { again = execFileSync('node', [path.join(dev.site, 'scripts', 'render_presets.mjs')], { env: { ...process.env }, encoding: 'utf8' }); } catch (e) { again = `${e.stdout || ''}${e.stderr || ''}`; }
  ok('名前を変える：名前だけ変えても、できあがりの画像は作り直さない（out/stamps.json の印に名前を入れない）', m0 > 0 && again.includes('最新です') && fs.statSync(out2).mtimeMs === m0, again.trim().split('\n').pop());
  ok('保存のあいだ、鍵の値はコミットにもファイルにも入っていない', !JSON.stringify(gh.log).includes(TEST_TOKEN) && !fs.readFileSync(path.join(dev.site, 'assets', PID, 'project.json'), 'utf8').includes(TEST_TOKEN));
}

ok('最後まで、読み込みの失敗・エラーが出ていない', errors.length === 0, errors.slice(0, 5).join(' / '));
await browser.close();
if (dev) dev.close();
const ng = results.filter((r) => !r.pass);
console.log(`\n${results.length}項目のうち ○${results.length - ng.length}・×${ng.length}（${BASE}）`);
process.exit(ng.length ? 1 : 0);
