// ブランドキット（案件のトンマナの登録コーナー）。ロゴ・カラー・フォント・部品の見た目・絵柄の説明・素材。
// ここで変えた所は、その場で右の画像に出る。「保存」を押すまでは保存しない（保存先は assets/案件のid/project.json）。
// 部品の見た目の「小さな見本」は、本物と同じCSS（app/tone.js）で、その案件の色のまま描く。

import { h, $, clone } from './ui.js';
import { BASE_CSS } from './engine.js';
import { resolveTone, toneCss, toneRoot, fxHtml, goldStops, mixHex, KIT_COLORS, STYLES } from './tone.js';
import { FONTS, SAMPLE, loadPreviews, fontInfo } from './fonts.js';
import { loadThumb } from './images.js';
import { KIND_NAMES } from './repo.js';
import { hasToken } from './github.js';
import { GEM_KINDS, geminiText } from './gemini.js';

const HEX = /^#[0-9a-f]{6}$/i;
const HL = { glow: '文字の色＋白フチ', outline: '白＋濃いフチ', gold3d: '金・立体', flat: 'ベタ（フチなし）' };
const G = '<div class="bgx t-ground"></div>', P = '<div class="bgx t-paper"></div>';
// [キー, 日本語の項目名, { 値: 日本語の名前 }, 見本のHTML]
const PARTS = [
  ['headline.ground', '大見出しの飾り（明るい地の上）', HL, `${G}<div class="t-h1"><span class="t-ink">見出し</span></div>`],
  ['headline.hero', '大見出しの飾り（濃い地・見せ場の上）', HL, '<div class="bgx t-hero"><div class="t-h1"><span class="t-ink">見出し</span></div></div>'],
  ['text', '地の上の文字', { glow: '文字の色＋白フチ', outline: '白＋濃いフチ' }, `${G}<div class="t-on">地の上の文字</div>`],
  ['em', '強調', { grad: 'グラデーション', gold: '金', flat: 'ベタ' }, `${G}<div class="t-h1 sm"><span class="t-ink">ここを<span class="em"><span class="em-t">強調</span></span></span></div>`],
  ['underline', '下線', { brush: '金の筆の線', marker: '太いマーカー' }, `${P}<div class="ink"><span class="mk ul">下線を引く</span></div>`],
  ['band.top', '帯（上の帯）', { line: '主役の色＋金の線', solid: '濃い帯＋白い太字' }, `${G}<div class="t-band strip">上の帯</div>`],
  ['band.cap', '小見出しの札', { pill: '丸い札', band: '端から端までの帯' }, `${G}<div class="t-capwrap strip"><span class="t-cap">小見出し</span></div>`],
  ['band.foot', '下の帯', { edge: '金の線＋白い文字', solid: '金の文字' }, `${G}<div class="t-foot strip">下の帯 <span class="num">12</span>日</div>`],
  ['card.style', 'カード', { frame: '金の二重線の枠', soft: 'やわらかい影' }, `${G}<div class="t-card inner">カード</div>`],
  ['card.number', '番号の丸', { ring: '白と金の輪', plain: '白い輪' }, `${G}<div class="t-no">1</div>`],
  ['card.chip', 'ラベル', { rotate: '行ごとに色を回す', solid: '全部主役の色' }, `${P}<div data-i="0"><span class="t-chip">特典</span></div><div data-i="1"><span class="t-chip">限定</span></div><div data-i="2"><span class="t-chip">動画</span></div>`],
  ['button', 'ボタン', { gloss: '主役の色のつや', rim: '濃い色＋金のフチ' }, `${P}<div class="t-btn"><div class="t-btn-label">ボタン</div></div>`],
  ['badge', '札', { accent: '金の札', seal: '札の色＋金のフチ' }, `${P}<span class="t-pill">小さな札</span><span class="t-badge">札</span>`],
  ['bg.style', '地の塗り方', { tint: '主役の色のうすい地', split: '主役の色から白へ' }, G],
];
const FX = [['arcs', '金の線'], ['sparks', '星'], ['confetti', '紙ふぶき'], ['glints', '小さな光'], ['rays', '光の筋']];
const MINI_CSS = `
.m{--u:.45px;position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:5px;font-size:12px;font-weight:700;overflow:hidden;color:var(--c-ink)}
.m .bgx{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.m>*:not(.bgx){position:relative}
.m .t-h1{font-size:25px;line-height:1.4;white-space:nowrap;--u:.5px}
.m .t-h1.sm{font-size:19px}
.m .t-on{font-size:14px;font-weight:900;white-space:nowrap}
.m .ink{font-size:15px;font-weight:900;isolation:isolate;color:var(--c-text)}
.m .strip{position:absolute!important;left:0;right:0;top:50%;height:26px;margin-top:-13px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:12.5px;white-space:nowrap}
.m .t-cap{padding:3px 14px;font-size:12px;font-weight:900}
.m .t-card{width:92px;height:38px;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--t-card-ink);--u:.6px}
.m .t-no{width:30px;height:30px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:15px;--u:.6px}
.m .t-chip{display:block;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:900}
.m .t-btn{width:110px;height:30px;border-radius:15px;display:flex;align-items:center;justify-content:center}
.m .t-btn-label{font-size:13px;line-height:1.5}
.m .t-pill{padding:2px 9px;border-radius:10px;font-size:10px;font-weight:900}
.m .t-badge{padding:3px 9px;font-size:11px;font-weight:900;border-radius:4px}
`;
const W = 120, H = 50;

function mini(tone, inner, fx) {
  const host = h('span', { class: 'pv' });
  const sh = host.attachShadow({ mode: 'open' });
  const st = document.createElement('style');
  st.textContent = `${BASE_CSS}\n${toneCss(tone)}\n${MINI_CSS}`;
  const root = document.createElement('div');
  root.className = 'ri-root';
  const tr = toneRoot(tone);
  for (const [k, v] of Object.entries({ '--W': `${W}px`, '--H': `${H}px`, ...tr.vars })) root.style.setProperty(k, v);
  root.classList.add(...tr.classes);
  for (const [k, v] of Object.entries(tr.attrs)) root.setAttribute(k, v);
  if (fx) {
    const f = fxHtml(tone, fx, W * 5, H * 5, 'pv');
    inner = `<div class="bgx ${fx === 'hero' ? 't-hero' : 't-ground'}"><div class="t-fx ${f.rays ? 'rays' : ''}">${f.html}</div></div>`;
  }
  root.innerHTML = `<div class="m">${inner}</div>`;
  sh.append(st, root);
  return host;
}
const getIn = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
function setIn(o, path, val) {
  const p = path.split('.');
  let v = o;
  for (const k of p.slice(0, -1)) { if (!v[k] || typeof v[k] !== 'object') v[k] = {}; v = v[k]; }
  if (val === undefined) delete v[p[p.length - 1]]; else v[p[p.length - 1]] = val;
}

// app＝画面本体（app/app.js）から渡す：S・changed()・saveKit()・resetKit()・intake(files, hint)・removeAsset(a)・saveSession()・addFont(file)・assets(kind)
export function initKit(app) {
  const { S } = app;
  const body = $('#kitBody');
  const el = {};
  let partsTimer = 0;
  const draftTone = () => S.draft.tone;
  const variant = (path, val) => { const t = clone(draftTone()); setIn(t, path, val); return resolveTone({ colors: S.project.colors, tone: t }, S.colorOver); };
  const touch = (what) => { app.changed(what); head(); };

  // ---------- いちばん上：保存・元に戻す ----------
  function head() {
    const dirty = app.dirty();
    $('#kitDirty').hidden = !dirty;
    $('#kitDots').replaceChildren(...['main', 'band', 'deep', 'accent'].map((k) => h('i', { style: `background:${S.tone.colors[k]}` })));
    el.save.disabled = !dirty || !hasToken();
    el.reset.disabled = !dirty;
    el.keyNote.hidden = hasToken();
  }

  // ---------- 1 ロゴ ----------
  function thumbOf(a) {
    const t = h('span', { class: `kthumb ${a.kind}`, title: a.name });
    if (a.thumb) t.style.backgroundImage = `url("${a.thumb}")`;
    else loadThumb(a.id, a.src, a.kind).then((u) => { t.style.backgroundImage = `url("${u}")`; }).catch(() => {});
    return t;
  }
  function logos() {
    const list = app.assets('logo');
    const def = (S.draft.kit || {}).logo || '';
    el.logos.replaceChildren(
      ...list.map((a) => h('div', { class: `klogo ${def === a.name ? 'on' : ''}`, dataset: { file: a.name } }, thumbOf(a),
        a.tmp ? h('span', { class: 'tagx' }, '未保存') : h('button', { type: 'button', class: 'kstar', title: 'いつも使うロゴにする', 'aria-pressed': String(def === a.name), onclick: () => { S.draft.kit.logo = def === a.name ? '' : a.name; if (!S.draft.kit.logo) delete S.draft.kit.logo; logos(); touch('logo'); } }, def === a.name ? '★ いつも使う' : '☆ いつも使う'),
        h('button', { type: 'button', class: 'kdel', onclick: () => app.removeAsset(a) }, '消す'))),
      fileTile('＋ ロゴを入れる', 'image/png,image/jpeg,image/svg+xml,image/webp,.svg', 'logo', 'kitLogoFile'));
    if (!list.length) el.logos.append(h('p', { class: 'hint' }, 'PNG・JPG・SVG・WebP。カラー・白抜き・横長など、何枚でも入れられます。'));
  }
  function fileTile(label, accept, hint, id) {
    const file = h('input', { type: 'file', accept, multiple: true, id });
    file.addEventListener('change', () => { if (file.files.length) app.intake([...file.files], hint); file.value = ''; });
    return h('label', { class: 'kadd' }, label, file);
  }

  // ---------- 2 カラー ----------
  function effective(k) {
    const c = S.tone.colors;
    if (k === 'gold') return goldStops(S.tone);
    if (k === 'edge') return S.tone.edge || mixHex(c.band, '#000000', 45);
    return c[k];
  }
  function colors() {
    const dc = draftTone().colors || (draftTone().colors = {});
    const auto = (k) => ['band', 'deep', 'badge', 'gold', 'edge'].includes(k) && dc[k] == null;
    el.colors.replaceChildren(...KIT_COLORS.map(([k, name, use]) => {
      const row = h('div', { class: 'kc', dataset: { k } });
      const label = h('div', { class: 'kc-name' }, h('b', {}, name), h('small', {}, use));
      const set = (val, i) => {
        if (k === 'gold') { const g = [...effective('gold')]; g[i] = val; dc.gold = g; } else dc[k] = val;
        touch('tone'); partsSoon(); sync();
      };
      const cells = [];
      const vals = () => (k === 'gold' ? effective('gold') : [effective(k)]);
      vals().forEach((v, i) => {
        const inp = h('input', { type: 'color', 'aria-label': k === 'gold' ? `${name} ${i + 1}` : name });
        inp.value = v;
        inp.addEventListener('input', () => set(inp.value.toLowerCase(), i));
        cells.push(inp);
      });
      let hex = null;
      if (k !== 'gold') {
        hex = h('input', { type: 'text', class: 'kc-hex', maxlength: '7', spellcheck: 'false', 'aria-label': `${name}（#と6けた）` });
        hex.value = effective(k);
        hex.addEventListener('input', () => { let v = hex.value.trim(); if (/^[0-9a-f]{6}$/i.test(v)) v = `#${v}`; hex.classList.toggle('bad', !HEX.test(v)); if (HEX.test(v)) set(v.toLowerCase(), 0); });
      }
      const back = h('button', { type: 'button', class: 'kc-auto', title: 'ほかの色から自動で作る色に戻す', onclick: () => { delete dc[k]; touch('tone'); colors(); partsSoon(); } }, '自動に戻す');
      const tag = h('span', { class: 'kc-tag' }, '自動');
      const sync = () => {
        vals().forEach((v, i) => { if (cells[i].value !== v) cells[i].value = v; });
        if (hex && document.activeElement !== hex) { hex.value = effective(k); hex.classList.remove('bad'); }
        tag.hidden = !auto(k);
        back.hidden = auto(k) || !['band', 'deep', 'badge', 'gold', 'edge'].includes(k);
      };
      row.append(...[h('div', { class: `kc-sw ${k === 'gold' ? 'gold' : ''}` }, cells), label, hex, tag, back].filter(Boolean));
      sync();
      row._sync = sync;
      return row;
    }));
  }
  const syncColors = () => { for (const r of el.colors.children) r._sync && r._sync(); };

  // ---------- 3 フォント ----------
  const FONT_ROLES = [['base', '本文'], ['display', '見出し・ボタン'], ['hero', '見せ場の見出し']];
  let openList = null;
  const closeList = () => { if (openList) { openList.remove(); openList = null; } };
  document.addEventListener('mousedown', (e) => { if (openList && !e.target.closest('.fp')) closeList(); });
  const custom = () => ((S.draft.kit || {}).fonts || []);
  const pvFam = (name) => (fontInfo(name) ? `"pv ${name}","${name}",sans-serif` : `"${name}",sans-serif`);
  function fonts() {
    closeList();
    el.fonts.replaceChildren(...FONT_ROLES.map(([role, label]) => {
      const cur = S.tone.font[role];
      const btn = h('button', { type: 'button', class: 'fp-btn', 'aria-haspopup': 'listbox', dataset: { role }, style: `font-family:${pvFam(cur)}` }, cur);
      const wrap = h('div', { class: 'fp' }, btn);
      btn.addEventListener('click', () => {
        if (openList && openList.parentNode === wrap) { closeList(); return; }
        closeList();
        const item = (name, mine) => h('button', { type: 'button', role: 'option', class: `fp-item ${name === cur ? 'on' : ''}`, dataset: { font: name }, style: `font-family:${pvFam(name)}`,
          onclick: () => { if (!draftTone().font) draftTone().font = {}; draftTone().font[role] = name; closeList(); touch('font'); fonts(); } },
        h('span', {}, name), h('small', {}, mine ? '自分で入れた書体' : SAMPLE));
        openList = h('div', { class: 'fp-list', role: 'listbox' }, custom().map((f) => item(f.family, true)), FONTS.map((f) => item(f.name, false)));
        wrap.append(openList);
        const on = openList.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
      });
      return h('div', { class: 'kf' }, h('span', { class: 'kf-lb' }, label), wrap);
    }));
    const file = h('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2', id: 'kitFontFile' });
    file.addEventListener('change', () => { if (file.files[0]) app.addFont(file.files[0]); file.value = ''; });
    el.fonts.append(h('div', { class: 'kf-add' },
      h('label', { class: `kadd ${hasToken() ? '' : 'off'}` }, '＋ 自分の書体を入れる（TTF・OTF・WOFF・WOFF2）', hasToken() ? file : null),
      h('p', { class: 'hint' }, hasToken() ? '使ってよい書体かを確かめてから入れてください（商用で使えるか・画像に使ってよいか）。入れた書体は、この案件のプルダウンに出ます。' : '設定で鍵を登録すると、自分の書体を入れられます。'),
      custom().length ? h('p', { class: 'hint' }, `入れてある書体：${custom().map((f) => f.family).join('・')}`) : null));
  }

  // ---------- 4 部品の見た目 ----------
  const partsSoon = () => { clearTimeout(partsTimer); partsTimer = setTimeout(() => { if ($('#kit').open) parts(); }, 250); };
  function parts() {
    const rows = [];
    for (const [path, label, names, html] of PARTS) {
      const cur = getIn(S.tone, path);
      rows.push(h('div', { class: 'kp', dataset: { k: path } }, h('div', { class: 'kp-lb' }, label),
        h('div', { class: 'kp-opts' }, STYLES[path].map((v) => h('button', { type: 'button', class: `kp-opt ${v === cur ? 'on' : ''}`, dataset: { v }, 'aria-pressed': String(v === cur),
          onclick: () => { setIn(draftTone(), path, v); touch('tone'); parts(); } }, mini(variant(path, v), html), h('span', {}, names[v] || v))))));
    }
    // 角の丸さ
    const rad = h('input', { type: 'range', min: '0', max: '40', step: '1' });
    rad.value = S.tone.card.radius;
    const radOut = h('output', {}, `${S.tone.card.radius}px`);
    rad.addEventListener('input', () => { setIn(draftTone(), 'card.radius', Number(rad.value)); radOut.textContent = `${rad.value}px`; touch('tone'); });
    rows.push(h('div', { class: 'kp', dataset: { k: 'card.radius' } }, h('div', { class: 'kp-lb' }, 'カードの角の丸さ'), h('div', { class: 'kp-range' }, rad, radOut)));
    // 背景の飾り（いくつでも選べる）
    for (const [where, label] of [['ground', '背景の飾り（明るい地）'], ['hero', '背景の飾り（濃い地・見せ場）']]) {
      const cur = S.tone.bg[where];
      rows.push(h('div', { class: 'kp', dataset: { k: `bg.${where}` } }, h('div', { class: 'kp-lb' }, label, h('small', {}, 'いくつでも選べます')),
        h('div', { class: 'kp-opts' }, FX.map(([v, name]) => {
          const t = clone(draftTone()); setIn(t, `bg.${where}`, [v]); setIn(t, 'bg.density', 1.4);
          return h('button', { type: 'button', class: `kp-opt ${cur.includes(v) ? 'on' : ''}`, dataset: { v }, 'aria-pressed': String(cur.includes(v)),
            onclick: () => { const next = FX.map(([x]) => x).filter((x) => (x === v ? !cur.includes(x) : cur.includes(x))); setIn(draftTone(), `bg.${where}`, next); touch('tone'); parts(); } },
          mini(resolveTone({ colors: S.project.colors, tone: t }, S.colorOver), '', where), h('span', {}, name));
        }))));
    }
    const den = h('input', { type: 'range', min: '0', max: '2', step: '0.1' });
    den.value = S.tone.bg.density;
    const denOut = h('output', {}, String(S.tone.bg.density));
    den.addEventListener('input', () => { setIn(draftTone(), 'bg.density', Number(den.value)); denOut.textContent = den.value; touch('tone'); });
    rows.push(h('div', { class: 'kp', dataset: { k: 'bg.density' } }, h('div', { class: 'kp-lb' }, '飾りの濃さ', h('small', {}, '0で飾りなし・1がふつう')), h('div', { class: 'kp-range' }, den, denOut)));
    el.parts.replaceChildren(...rows);
  }

  // ---------- 5 絵柄・キャラの説明 ＋ Geminiに渡す文 ----------
  function art() {
    el.art.value = (S.draft.kit || {}).art || '';
    el.gemOut.hidden = true;
  }
  const gemText = () => geminiText({ tone: S.tone, name: S.draft.name || S.project.name, art: (S.draft.kit || {}).art || '', tpl: S.tpl, size: S.size, kind: el.gemKind.value });

  // ---------- 6 素材 ----------
  function assets() {
    const list = app.assets('any').filter((a) => a.kind !== 'logo');
    const tmp = app.assets('any').filter((a) => a.tmp);
    el.assets.replaceChildren(
      ...list.map((a) => h('div', { class: 'kasset', dataset: { file: a.name } }, thumbOf(a),
        h('span', { class: 'kasset-kind' }, KIND_NAMES[a.kind] || ''), a.tmp ? h('span', { class: 'tagx' }, '未保存') : null,
        h('button', { type: 'button', class: 'kdel', onclick: () => app.removeAsset(a) }, '消す'))),
      fileTile('＋ 素材を入れる', 'image/*', 'any', 'kitAssetFile'));
    el.assetsNote.replaceChildren(tmp.length ? h('span', { class: 'unsaved-line' }, `未保存の素材が${tmp.length}枚あります。`,
      h('button', { type: 'button', class: 'mini', id: 'kitSaveAssets', disabled: !hasToken(), onclick: () => app.saveSession() }, '保存'), hasToken() ? null : '（設定で鍵を登録すると保存できます）') : 'ここに画像をドラッグしても入ります。貼り付け（Ctrl/⌘＋V）も使えます。');
  }

  // ---------- 骨組み ----------
  const sec = (n, title, ...kids) => h('section', { class: 'ks', id: `kitSec${n}` }, h('h4', {}, h('b', {}, String(n)), title), ...kids);
  el.save = h('button', { type: 'button', class: 'mini', id: 'kitSave', onclick: () => app.saveKit() }, '保存');
  el.reset = h('button', { type: 'button', class: 'mini ghost', id: 'kitReset', onclick: () => app.resetKit() }, '元に戻す');
  el.keyNote = h('span', { class: 'key-note' }, '設定で鍵を登録すると保存できます');
  el.msg = h('span', { class: 'kit-msg', id: 'kitMsg' });
  el.logos = h('div', { class: 'klogos', id: 'kitLogos' });
  el.colors = h('div', { class: 'kcolors', id: 'kitColors' });
  el.fonts = h('div', { class: 'kfonts', id: 'kitFonts' });
  el.parts = h('div', { class: 'kparts', id: 'kitParts' });
  el.art = h('textarea', { id: 'kitArt', rows: '5', spellcheck: 'false', placeholder: '例：オレンジから白へのグラデーションの地。キャラはちびキャラで、銀髪・赤いパーカー…' });
  el.art.addEventListener('input', () => { if (!S.draft.kit) S.draft.kit = {}; S.draft.kit.art = el.art.value; if (!el.art.value.trim()) delete S.draft.kit.art; touch('kit'); });
  el.gemKind = h('select', { class: 'select', id: 'gemKind', 'aria-label': '素材の種類' }, GEM_KINDS.map(([k, lab]) => h('option', { value: k }, lab)));
  el.gemCopy = h('button', { type: 'button', class: 'mini', id: 'gemCopy' }, 'Geminiに渡す文をコピー');
  el.gemText = h('textarea', { id: 'gemText', readonly: true, rows: '9', spellcheck: 'false' });
  el.gemOut = h('div', { id: 'gemOut', hidden: true }, h('p', { class: 'hint' }, 'コピーしました。Geminiに貼って、できた画像を「＋ 素材を入れる」に入れてください。'), el.gemText);
  el.gemCopy.addEventListener('click', async () => {
    const text = gemText();
    el.gemText.value = text;
    el.gemOut.hidden = false;
    try { await navigator.clipboard.writeText(text); } catch (e) { el.gemText.select(); document.execCommand('copy'); }
    el.gemCopy.textContent = 'コピーしました';
    setTimeout(() => { el.gemCopy.textContent = 'Geminiに渡す文をコピー'; }, 1800);
  });
  el.gemKind.addEventListener('change', () => { if (!el.gemOut.hidden) el.gemText.value = gemText(); });
  el.assets = h('div', { class: 'kassets', id: 'kitAssets' });
  el.assetsNote = h('p', { class: 'hint', id: 'kitAssetsNote' });
  for (const box of [el.assets, el.logos]) {
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
    box.addEventListener('dragleave', () => box.classList.remove('drag'));
    box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drag'); const fl = [...(e.dataTransfer.files || [])]; if (fl.length) app.intake(fl, box === el.logos ? 'logo' : 'any'); });
  }
  body.replaceChildren(
    h('div', { class: 'kit-head' }, el.save, el.reset, el.keyNote, el.msg),
    h('p', { class: 'hint' }, '変えた所は、すぐ右の画像に出ます。「保存」を押すと、この案件のトンマナとして残ります（どの型にも同じ見た目で出ます）。'),
    sec(1, 'ロゴ', el.logos),
    sec(2, 'カラー', el.colors),
    sec(3, 'フォント', el.fonts),
    sec(4, '部品の見た目', el.parts),
    sec(5, '絵柄・キャラの説明', h('p', { class: 'hint' }, 'Geminiに伝える用です。画像の雰囲気・キャラの見た目・入れる飾り・入れないものを、文章で書いておきます。'), el.art,
      h('div', { class: 'gem-row' }, h('label', { for: 'gemKind' }, '作る素材'), el.gemKind, el.gemCopy), el.gemOut),
    sec(6, '素材', el.assets, el.assetsNote));
  $('#kit').addEventListener('toggle', () => { if ($('#kit').open) { loadPreviews(); parts(); } });

  return {
    // 案件が変わった・元に戻した・保存した：全部描き直す
    render() { head(); logos(); colors(); fonts(); art(); assets(); if ($('#kit').open) parts(); },
    head, syncColors, logos, assets, fonts,
    msg(text, err) { el.msg.textContent = text || ''; el.msg.classList.toggle('err', !!err); },
    gemText,
  };
}
