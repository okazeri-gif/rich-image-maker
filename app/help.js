// 上のメニューのポップアップ2つ（「型とサイズの足し方」「キャラクターを入れる場所」）の文。
// 文は司令塔が決めたもの。言い回しを変えない（使う人が読む文なので、やさしい日本語のまま）。

import { h, modal } from './ui.js';

const code = (t) => h('code', {}, t);
const b = (t) => h('b', {}, t);
const step = (title, ...lines) => h('li', {}, h('b', { class: 'help-step' }, title), h('ul', {}, lines.map((l) => h('li', {}, l))));

const SIZES = [
  ['リッチメッセージ（縦長）', '1040×1300'],
  ['リッチメッセージ（正方形）', '1040×1040'],
  ['リッチメッセージ（横長）', '1040×520'],
  ['リッチメニュー（大）', '2500×1686'],
  ['リッチメニュー（小）', '2500×843'],
];

// 今ある型の名前とサイズ（templates/index.json と、それぞれの template.json の sizes から、その場で読む）
async function templateList(index) {
  const rows = await Promise.all(index.map(async (t) => {
    try {
      const def = await fetch(`templates/${t.id}/template.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('x'); return r.json(); });
      return [def.name || t.name, (def.sizes || []).map((s) => `${s.w}×${s.h}`).join('・')];
    } catch (e) { return [t.name, '（読めませんでした）']; }
  }));
  return rows;
}

// 型とサイズの足し方。index＝templates/index.json の中身
export function openTplHelp(index) {
  const now = h('tbody', { id: 'helpTplNow' }, h('tr', {}, h('td', { colspan: '2' }, '読み込み中…')));
  const body = h('div', { class: 'help' },
    h('p', { class: 'help-lead' }, '型は、この画面からは足せません。', b('Claude が指示書を書いて、Claude Code（CC）が足します。'), ' ゼリがやるのは「手本を渡す」「ファイルを置く」「一言打つ」の3つだけ。'),
    h('ol', { class: 'help-steps' },
      step('手本の画像とサイズを、Claude に渡す',
        'Claude のチャット（どのプロジェクトでもよい）で「リッチ画像メーカーに型を足したい」と言う。',
        '渡すもの：真似したい画像（他社のイケてるリッチ画像のスクショでよい）／作りたいサイズ（下の「よく使うサイズ」から）／何に使うか（告知・特典の紹介・リマインドなど）。',
        '手本から真似するのは「配置・大きさの比・余白」だけ。色や飾りは、案件のブランドキットのものになる。'),
      step('Claude が指示書を書く',
        ['Claude が手本を見て、「何をどこに置くか」を指示書（', code('…指示書_番号_….md'), ' というファイル）にする。'],
        '番号は、フォルダにある一番大きい番号の次。'),
      step('指示書をフォルダに置いて、CC に一言',
        ['ファイルを ', code('~/Github/rich-image-maker'), ' に置く。'],
        'Cursor のターミナルで CC に「◯◯.md を読んで」と打つ（頭に Claude が言ったモデル名を付ける）。'),
      step('CC が型を足して、公開する',
        'CC が型のフォルダを1つ作って、型の一覧に1行足す。',
        'CC の報告を Claude に貼る。Claude が見本の画像を見て、OK か直しかを言う。'),
      step('数分後、「2 型とサイズ」に新しい型が出る',
        '出ないときは、ページを再読み込みする。',
        'どの案件でも、その案件の色・飾りで使える。')),
    h('h4', {}, 'よく使うサイズ'),
    h('table', { class: 'help-table' }, h('thead', {}, h('tr', {}, h('th', {}, '使い道'), h('th', {}, 'サイズ'))),
      h('tbody', {}, SIZES.map(([use, size]) => h('tr', {}, h('td', {}, use), h('td', {}, size))))),
    h('p', { class: 'help-foot' }, '今ある型に別のサイズを足すとき（例：告知型に正方形も）も、同じ流れです。文字の位置を決め直すので、手間は新しい型を1つ足すのとほぼ同じです。'),
    h('h4', {}, '今ある型'),
    h('table', { class: 'help-table' }, h('thead', {}, h('tr', {}, h('th', {}, '型'), h('th', {}, 'サイズ'))), now),
    h('div', { class: 'modal-btns' }, h('button', { type: 'button', class: 'mini ghost', id: 'helpClose', onclick: () => m.close(null) }, '閉じる')));
  const m = modal('型とサイズの足し方', body, { wide: true, id: 'helpTpl' });
  templateList(index || []).then((rows) => now.replaceChildren(...rows.map(([name, sizes]) => h('tr', {}, h('td', {}, name), h('td', {}, sizes)))));
  return m;
}

// キャラクターを入れる場所。go(where)＝ポップアップを閉じたあと、その場所へ飛ぶ（where＝'gen'・'assets'・'pick'・'art'）
export function openCharHelp(go) {
  const jump = (where, label) => h('button', { type: 'button', class: 'mini', dataset: { go: where }, onclick: () => { m.close(where); go(where); } }, label);
  const card = (no, title, lines, btn) => h('div', { class: 'help-card' }, h('h4', {}, h('i', {}, no), title), h('ul', {}, lines.map((l) => h('li', {}, l))), btn);
  const body = h('div', { class: 'help' },
    h('p', { class: 'help-lead' }, 'キャラクター（人物）まわりは3か所あります。全部、今選んでいる案件のものです。'),
    card('①', 'キャラの絵を作る', [
      '上のメニューの「背景・キャラクター生成」。作りたい絵を言葉で入れると、Gemini に貼る文ができます。',
    ], jump('gen', '背景・キャラクター生成を開く')),
    card('②', 'できた絵を、この案件の素材として入れる', [
      '「1 案件」→「ブランドキット」→「6 素材」の「＋ 素材を入れる」。ドラッグでも、貼り付け（⌘＋V）でも入ります。',
      '背景が緑一色の絵は、自動で切り抜きになります。',
      '「保存」を押すまで、その場かぎりです（設定で鍵の登録が要ります）。',
    ], jump('assets', '素材の一覧を開く')),
    card('③', '画像に載せるキャラを選ぶ', [
      '「3 素材と文言」の「素材」で、人物を選びます。位置と大きさは、いちばん下の「微調整」。',
      '人物の置き場がない型もあります（そのときは人物の欄が出ません）。',
    ], jump('pick', '素材を選ぶ所へ')),
    h('div', { class: 'help-card plain' },
      h('p', {}, 'キャラの見た目の説明（銀髪・赤いパーカーなど）は、ブランドキットの「5 絵柄・キャラの説明」に書いておきます。「背景・キャラクター生成」が毎回それを使います。'),
      jump('art', '絵柄・キャラの説明を開く')),
    h('div', { class: 'modal-btns' }, h('button', { type: 'button', class: 'mini ghost', id: 'helpClose', onclick: () => m.close(null) }, '閉じる')));
  const m = modal('キャラクターを入れる場所', body, { wide: true, id: 'helpChar' });
  return m;
}
