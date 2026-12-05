// 「背景・キャラクター生成」の画面。
// 音声入力でバーッと喋った文を入れる → Claude が「描いてほしいもの」に整える → 決まり（文字なし・緑の背景・大きさ・色）をプログラムが足す
// → コピーして Gemini に貼る → できた絵を、この画面から素材に入れる。
// Claude を呼ぶのは app/claude.js。決まりを足すのは app/gemini.js（Claude には決まりを書かせない＝落とすことがない）。
// 最近作ったプロンプトは、このブラウザの中（localStorage）にだけ覚える。リポジトリには保存しない。

import { h, $ } from './ui.js';
import { loadTemplate } from './engine.js';
import { GEN_KINDS, OWN_RATIOS, geminiText, slotsFor, nearRatio } from './gemini.js';
import { hasKey, polish } from './claude.js';
import { R } from './repo.js';
import { isImage } from './intake.js';

const HIST_KEY = 'rim.gen.history';
const HIST_MAX = 10;
const GEMINI_URL = 'https://gemini.google.com/app';
const PLACEHOLDER = '例：30代の男の人が、夜の部屋でノートパソコンを見てガッツポーズしてる。画面にはチャートが映ってて、うれしそうな顔。ちょっとコミカルな感じで';
const MODES = [['cut', '切り抜いて使う（緑の背景）'], ['full', '四角い絵のまま使う（背景つき）']];

const readHist = () => { try { const v = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const writeHist = (list) => { try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, HIST_MAX))); } catch (e) { /* 覚えられなくても困らない */ } };
const pad = (n) => String(n).padStart(2, '0');
const when = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// app＝画面本体（app/app.js）から渡す：S・intake(files, hint)・openSettings()・openKit('art')・changeProject(id)・back()
export function initGen(app) {
  const { S } = app;
  const box = $('#gen');
  // kind＝作るもの。mode＝場面のイラストの使い方。sizeMode＝'tpl'（型に合わせる）・'own'（自分で選ぶ）。want＝最後に差し込んだ「描いてほしいもの」。made＝最後に自動で作った文（手で直したかを見る）
  const G = { kind: 'person', mode: 'cut', sizeMode: 'tpl', tplId: '', tpl: null, ratio: '3:4', want: '', made: '', busy: false };
  const el = {};
  const kname = () => (GEN_KINDS.find(([k]) => k === G.kind) || GEN_KINDS[0])[1];
  const noBg = () => G.kind === 'person' || G.kind === 'deco' || (G.kind === 'scene' && G.mode === 'cut');
  const art = () => ((S.draft && S.draft.kit) || {}).art || '';
  const size = () => (G.tpl ? (S.tpl && S.tpl.id === G.tpl.id && S.size ? S.size : G.tpl.def.sizes[0]) : null);

  // ---------- できあがりの文 ----------
  const build = (want) => geminiText({
    tone: S.tone, name: (S.draft && S.draft.name) || S.project.name, art: art(),
    tpl: G.tpl, size: size(), kind: G.kind, mode: G.mode, want, ratio: G.sizeMode === 'own' ? G.ratio : '',
  });
  function put(want, input) {
    G.want = want;
    G.made = build(want);
    el.out.value = G.made;
    el.outBox.hidden = false;
    const list = readHist().filter((x) => x.prompt !== G.made);
    list.unshift({ ts: Date.now(), pid: S.project.id, pname: S.project.name, kind: G.kind, mode: G.mode, input, prompt: G.made });
    writeHist(list);
    history();
  }
  // 種類・大きさ・案件を変えたとき：できた文を手で直していなければ、同じ「描いてほしいもの」で作り直す
  function rebuild() {
    if (el.outBox.hidden || !G.want || el.out.value !== G.made) return;
    G.made = build(G.want);
    el.out.value = G.made;
  }
  function note(text, { err = false, buttons = [] } = {}) {
    el.note.replaceChildren(text ? h('span', {}, text) : '', ...buttons);
    el.note.hidden = !text;
    el.note.classList.toggle('err', err);
  }
  const rawBtn = () => h('button', { type: 'button', class: 'mini ghost', id: 'genRaw', onclick: () => { const t = el.input.value.trim(); if (!t) return; put(t, t); note('入れた文をそのまま使いました。'); } }, '入れた文をそのまま使う');
  const setBtn = () => h('button', { type: 'button', class: 'mini ghost', id: 'genOpenSettings', onclick: () => app.openSettings() }, '設定を開く');
  async function make() {
    if (G.busy) return;
    const text = el.input.value.trim();
    if (!text) { note('先に、描いてほしいものを入れてください。', { err: true }); el.input.focus(); return; }
    // 鍵が無い：入れた文をそのまま差し込む（決まりは、いつもどおりプログラムが足す）
    if (!hasKey()) {
      put(text, text);
      note('Claude の鍵が未登録なので、入れた文をそのまま使いました。設定で登録すると、文を整えてから作ります', { buttons: [setBtn()] });
      return;
    }
    G.busy = true;
    el.make.disabled = el.redo.disabled = true;
    el.make.textContent = '作っています…';
    note('');
    try {
      const want = await polish({ text, kindName: kname(), noBg: noBg(), art: art() });
      put(want, text);
    } catch (e) {
      // 失敗：理由を出して、そのまま使うかを選んでもらう（黙って切り替えない）
      note(e.message || 'Claude で文を作れませんでした。', { err: true, buttons: [rawBtn(), ...(e.kind === 'auth' || e.kind === 'none' ? [setBtn()] : [])] });
    } finally {
      G.busy = false;
      el.make.disabled = el.redo.disabled = false;
      el.make.textContent = 'プロンプトを作る';
    }
  }

  // ---------- 1 案件 ----------
  function project() {
    el.project.replaceChildren(...R.projects.map((p) => h('option', { value: p.id }, p.name)));
    el.project.value = S.project.id;
    const a = art().trim();
    el.art.replaceChildren(a
      ? h('details', { class: 'gen-art' }, h('summary', {}, '絵柄・キャラの説明（ブランドキットから。毎回これを使います）'), h('p', {}, a))
      : h('p', { class: 'gen-art-none', id: 'genArtNone' }, '絵柄・キャラの説明：まだ書いていません。書くとキャラの見た目がそろいます',
        h('button', { type: 'button', class: 'mini ghost', id: 'genOpenKit', onclick: () => app.openKit('art') }, 'ブランドキットを開く')));
  }

  // ---------- 2 作るもの ----------
  function kinds() {
    for (const b of el.kinds.children) b.classList.toggle('on', b.dataset.k === G.kind);
    for (const b of el.modes.children) b.classList.toggle('on', b.dataset.m === G.mode);
    el.modeRow.hidden = G.kind !== 'scene';
  }

  // ---------- 3 大きさ ----------
  async function pickTpl(id) {
    G.tplId = id;
    try { G.tpl = await loadTemplate(id); } catch (e) { G.tpl = null; }
    sizes();
    rebuild();
  }
  function sizes() {
    for (const b of el.sizeModes.children) b.classList.toggle('on', b.dataset.s === G.sizeMode);
    el.tplRow.hidden = G.sizeMode !== 'tpl';
    el.ratios.hidden = G.sizeMode !== 'own';
    for (const b of el.ratios.children) b.classList.toggle('on', b.dataset.r === G.ratio);
    if (el.tpl.value !== G.tplId) el.tpl.value = G.tplId;
    if (G.sizeMode !== 'tpl' || !G.tpl) { el.ratioNote.textContent = ''; return; }
    const slots = slotsFor(G.tpl, size(), G.kind, G.mode);
    el.ratioNote.textContent = slots.length
      ? slots.map((f) => (f.w && f.h ? `${f.label}：${f.w}×${f.h}（比は ${nearRatio(f.w, f.h).text}）` : `${f.label}：大きさの決まりなし`)).join('　／　')
      : `この型には、${kname()}の置き場がありません（よく使う比で作ります）。`;
  }

  // ---------- 8 最近作ったプロンプト ----------
  function history() {
    const list = readHist();
    el.hist.replaceChildren(...(list.length ? list.map((x, i) => h('button', { type: 'button', class: 'gen-hist-item', dataset: { i: String(i) }, title: '押すと、入れた文とできたプロンプトを戻します', onclick: () => restore(x) },
      h('b', {}, `${when(x.ts)}　${(GEN_KINDS.find(([k]) => k === x.kind) || ['', ''])[1]}`), h('span', {}, x.pname || ''), h('small', {}, String(x.input || '').replace(/\s+/g, ' ').slice(0, 60))))
      : [h('p', { class: 'hint' }, 'まだありません。作ると、ここに10件まで残ります（このブラウザの中だけ）。')]));
  }
  function restore(x) {
    el.input.value = x.input || '';
    if (GEN_KINDS.some(([k]) => k === x.kind)) G.kind = x.kind;
    if (x.mode === 'cut' || x.mode === 'full') G.mode = x.mode;
    kinds(); sizes();
    // 戻した文は、そのまま出す（手で直した文として扱う＝種類や大きさを変えても勝手に作り直さない）
    G.want = ''; G.made = '';
    el.out.value = x.prompt || '';
    el.outBox.hidden = false;
    note('最近作ったプロンプトを戻しました。');
    el.input.scrollIntoView({ block: 'center' });
  }

  // ---------- 骨組み ----------
  const sec = (n, title, ...kids) => h('section', { class: 'step gen-step' }, h('h2', {}, h('b', {}, String(n)), title), ...kids);
  const seg = (id, list, key, on) => h('div', { class: 'gen-seg', id }, list.map(([v, lab]) => h('button', { type: 'button', dataset: { [key]: v }, onclick: () => on(v) }, lab)));
  el.project = h('select', { class: 'select', id: 'genProject', 'aria-label': '案件' });
  el.project.addEventListener('change', async () => {
    const ok = await app.changeProject(el.project.value);
    if (!ok) el.project.value = S.project.id;
    project(); rebuild();
  });
  el.art = h('div', { id: 'genArt' });
  el.kinds = seg('genKinds', GEN_KINDS, 'k', (v) => { G.kind = v; kinds(); sizes(); rebuild(); });
  el.modes = seg('genModes', MODES, 'm', (v) => { G.mode = v; kinds(); sizes(); rebuild(); });
  el.modeRow = h('div', { class: 'gen-sub', id: 'genModeRow', hidden: true }, h('span', {}, '使い方'), el.modes);
  el.sizeModes = seg('genSizeModes', [['tpl', '型に合わせる'], ['own', '自分で選ぶ']], 's', (v) => { G.sizeMode = v; sizes(); rebuild(); });
  el.tpl = h('select', { class: 'select', id: 'genTpl', 'aria-label': '型' });
  el.tpl.addEventListener('change', () => pickTpl(el.tpl.value));
  el.ratioNote = h('p', { class: 'hint', id: 'genRatioNote' });
  el.tplRow = h('div', { class: 'gen-sub col', id: 'genTplRow' }, el.tpl, el.ratioNote);
  el.ratios = seg('genRatios', OWN_RATIOS.map((r) => [r, r]), 'r', (v) => { G.ratio = v; sizes(); rebuild(); });
  el.input = h('textarea', { id: 'genInput', rows: '9', spellcheck: 'false', placeholder: PLACEHOLDER, 'aria-label': '描いてほしいもの' });
  el.make = h('button', { type: 'button', class: 'dl gen-make', id: 'genMake', onclick: make }, 'プロンプトを作る');
  el.note = h('div', { class: 'gen-note', id: 'genNote', hidden: true });
  el.out = h('textarea', { id: 'genOut', rows: '16', spellcheck: 'false', 'aria-label': 'できたプロンプト' });
  el.copy = h('button', { type: 'button', class: 'mini', id: 'genCopy' }, 'コピー');
  el.copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(el.out.value); } catch (e) { el.out.select(); document.execCommand('copy'); }
    el.copy.textContent = 'コピーしました';
    setTimeout(() => { el.copy.textContent = 'コピー'; }, 1800);
  });
  el.redo = h('button', { type: 'button', class: 'mini ghost', id: 'genRedo', onclick: make }, '作り直す');
  el.outBox = h('div', { id: 'genOutBox', hidden: true },
    h('p', { class: 'hint' }, '手で直せます。「コピー」して、Gemini に貼ってください。'),
    el.out,
    h('div', { class: 'gen-row' }, el.copy, h('a', { class: 'mini ghost', id: 'genGemini', href: GEMINI_URL, target: '_blank', rel: 'noopener' }, 'Gemini を開く'), el.redo));
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, id: 'genFile' });
  const hint = () => (G.kind === 'scene' ? 'any' : G.kind);
  file.addEventListener('change', () => { if (file.files.length) app.intake([...file.files], hint()); file.value = ''; });
  el.drop = h('label', { class: 'kadd gen-drop', id: 'genDrop' }, '＋ 素材を入れる', file);
  el.drop.addEventListener('dragover', (e) => { e.preventDefault(); el.drop.classList.add('drag'); });
  el.drop.addEventListener('dragleave', () => el.drop.classList.remove('drag'));
  el.drop.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); el.drop.classList.remove('drag'); const fl = [...(e.dataTransfer.files || [])].filter(isImage); if (fl.length) app.intake(fl, hint()); });
  el.hist = h('div', { class: 'gen-hist', id: 'genHist' });
  box.replaceChildren(h('div', { class: 'gen-in' },
    h('div', { class: 'gen-head' },
      h('button', { type: 'button', class: 'top-link', id: 'genBack', onclick: () => app.back() }, '← もどる'),
      h('h2', {}, '背景・キャラクター生成'),
      h('p', {}, '作りたい絵を言葉で入れると、Gemini に貼る文ができます。できた絵は、下の「＋ 素材を入れる」から入れます。')),
    sec(1, '案件', el.project, el.art),
    sec(2, '作るもの', el.kinds, el.modeRow),
    sec(3, '大きさ', el.sizeModes, el.tplRow, el.ratios),
    sec(4, '描いてほしいもの', h('p', { class: 'hint' }, '音声入力でそのまま喋って大丈夫です。言い直しや「えーと」が入っていても、整えてから文にします。'), el.input,
      h('div', { class: 'gen-row' }, el.make), el.note),
    sec(5, 'できたプロンプト', h('p', { class: 'hint', id: 'genOutEmpty' }, '「プロンプトを作る」を押すと、ここに出ます。'), el.outBox),
    sec(6, 'できた絵を入れる', el.drop,
      h('p', { class: 'hint' }, '画像をここにドラッグしても入ります。貼り付け（Ctrl/⌘＋V）も使えます。今選んでいる案件の素材に入ります。'),
      h('p', { class: 'status gen-say', id: 'genSay' })),
    sec(7, '最近作ったプロンプト', el.hist)));
  new MutationObserver(() => { $('#genOutEmpty').hidden = !el.outBox.hidden; }).observe(el.outBox, { attributes: true, attributeFilter: ['hidden'] });

  return {
    // 画面を出すとき・案件やブランドキットが変わったとき：今の中身に合わせ直す（入れた文・できた文は消さない）
    show() {
      if (!S.project || !S.index) return;
      project();
      if (el.tpl.children.length !== S.index.length) el.tpl.replaceChildren(...S.index.map((t) => h('option', { value: t.id }, t.name)));
      kinds();
      if (!G.tplId || !S.index.some((t) => t.id === G.tplId)) pickTpl((S.tpl && S.tpl.id) || S.index[0].id); else sizes();
      history();
    },
    state: () => ({ ...G, tpl: G.tpl && G.tpl.id }),
  };
}
