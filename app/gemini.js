// 「Geminiに渡す文」を作る。ブランドキット（トンマナの正本）から、Geminiに貼る日本語の説明文にする。
// Gemini＝絵を作る係（文字なしの素材）。このツール＝型で仕上げる係。
import { fontInfo } from './fonts.js';

export const GEM_KINDS = [['bg', '背景'], ['person', '人物・キャラ'], ['deco', '飾り']];
// 「背景・キャラクター生成」の画面で選べる種類。scene＝場面のイラスト（切り抜いて使う＝'cut'／四角い絵のまま使う＝'full'）
export const GEN_KINDS = [['bg', '背景'], ['person', '人物・キャラ'], ['scene', '場面のイラスト'], ['deco', '飾り']];
// 自分で選べる縦横の比
export const OWN_RATIOS = ['1:1', '4:5', '3:4', '9:16', '4:3', '16:9'];
// Geminiで指定しやすい縦横の比
const RATIOS = [[1, 1], [4, 5], [3, 4], [2, 3], [9, 16], [5, 4], [4, 3], [3, 2], [16, 9], [21, 9]];
export function nearRatio(w, h) {
  const r = Math.log(w / h);
  let best = RATIOS[0];
  for (const c of RATIOS) if (Math.abs(Math.log(c[0] / c[1]) - r) < Math.abs(Math.log(best[0] / best[1]) - r)) best = c;
  const exact = Math.abs(best[0] / best[1] - w / h) < 0.005;
  return { text: `${best[0]}:${best[1]}`, exact };
}
const shape = (w, h) => (w > h * 1.15 ? '横長' : h > w * 1.15 ? '縦長' : 'ほぼ正方形');
const HEAD = { gold3d: '金色のグラデーションで、濃いフチと影のある立体的な文字', outline: '白い文字に濃いフチ', glow: '濃い色の文字に白いフチと光', flat: 'フチなしの1色の文字' };
const sayFont = (name) => { const f = fontInfo(name); return f ? `${f.say}（${name}）` : `「${name}」という書体`; };

// 型の差し込み口のうち、その種類の絵を置ける所（[{ label, w, h }]。大きさが分からない所は w・h が 0）
export function slotsFor(tpl, size, kind, mode = 'cut') {
  const fits = (f) => (kind === 'bg' ? f.kind === 'bg'
    : kind === 'scene' ? (mode === 'full' ? f.kind === 'any' || f.kind === 'bg' : f.kind === 'any' || f.kind === 'person')
      : f.kind === kind || f.kind === 'any');
  return ((tpl && tpl.def.fields) || []).flatMap((f) => (f.type === 'repeat' ? f.fields.map((x) => ({ ...x, label: `${f.itemLabel || f.label}の${x.label}` })) : [f]))
    .filter((f) => f.type === 'image' && fits(f))
    .map((f) => {
      const [w, h] = Array.isArray(f.box) ? f.box : (f.kind === 'bg' && size ? [size.w, size.h] : [0, 0]);
      return { label: f.label.replace(/（.*/, ''), w, h };
    });
}

// tone＝resolveTone の戻り値。name＝案件の名前。art＝絵柄・キャラの説明。tpl＝型（{ def }）。size＝そのサイズ。
// kind＝'bg'・'person'・'deco'・'scene'（場面のイラスト。mode＝'cut'：切り抜いて使う／'full'：四角い絵のまま使う）
// want＝「描いてほしいもの」の文（あれば、いちばん上に入れる）。ratio＝自分で選んだ縦横の比（'4:5' など。あれば型の大きさの代わりに使う）
// want・ratio・mode を渡さなければ、ブランドキットの「Geminiに渡す文をコピー」と同じ文になる。
// 決まり（文字を入れない・緑の背景・大きさ・色）は、いつもここで足す（Claude には書かせない）。
export function geminiText({ tone, name, art, tpl, size, kind, mode = 'cut', want = '', ratio = '' }) {
  const c = tone.colors;
  const up = (x) => String(x).toUpperCase();
  const gold = tone.gold ? `${up(tone.gold[1])}〜${up(tone.gold[4])}` : up(c.accent);
  const kname = (GEN_KINDS.find(([k]) => k === kind) || GEN_KINDS[0])[1];
  const asked = String(want || '').trim();
  const L = [];
  L.push(`「${name}」というブランドの画像に使う素材（${kname}）を1枚作ってください。下の決まりを守ってください。`, '');
  if (asked) L.push('■ 描いてほしいもの', asked, '');
  L.push('■ トンマナ（色と雰囲気）');
  L.push(`・主役の色：${up(c.main)}（地の色・いちばん多く使う色）`);
  L.push(`・帯の色：${up(c.band)}（濃い帯）`);
  L.push(`・いちばん濃い色：${up(c.deep)}（下の帯・ボタン）`);
  L.push(`・金：${gold}（見出し・フチ・飾り）`);
  L.push(`・札の色：${up(c.badge)}（目立たせる所だけ）`);
  L.push(`・文字の雰囲気（文字は入れませんが、絵の雰囲気を合わせるための参考）：見出しは${sayFont(tone.font.display)}。${HEAD[tone.headline.ground] || ''}。`, '');
  L.push('■ 絵柄・キャラの説明');
  L.push((art || '').trim() || '（まだ書いていません。ブランドキットの「絵柄・キャラの説明」に書くと、ここに入ります）', '');
  L.push(asked ? `■ 決まり（${kname}）` : `■ 作ってほしいもの：${kname}`);
  L.push('・文字・ロゴ・数字は入れないでください（文字は、あとで別のツールで正確に載せます）。');
  if (kind === 'bg') {
    L.push('・人物・キャラは入れないでください。端から端まで絵で埋めてください（フチや余白は付けない）。');
    L.push('・上に文字やカードを載せるので、まん中はすっきりさせ、飾りは上と左右のふちに寄せてください。');
  } else if (kind === 'person') {
    L.push('・背景は緑一色（#00FF00）にしてください（あとで緑を自動で抜くためです）。グラデーションや模様にしないでください。');
    L.push('・影を背景に落とさないでください。床や地面も描かないでください。');
    L.push('・人物・キャラは1人だけ。頭の先から体が切れないように、まわりに少し緑の余白を残してください。');
    L.push('・服や持ち物に、背景と同じ緑色を使わないでください。');
  } else if (kind === 'scene' && mode === 'full') {
    L.push('・画面やチャートの中の文字も、読めない模様にしてください。');
    L.push('・端から端まで絵で埋めてください（フチや余白は付けない）。');
  } else if (kind === 'scene') {
    L.push('・画面やチャートの中の文字も、読めない模様にしてください。');
    L.push('・背景は緑一色（#00FF00）にしてください（あとで緑を自動で抜くためです）。グラデーションや模様にしないでください。');
    L.push('・影を背景に落とさないでください。床や地面も描かないでください。');
    L.push('・主役と小道具をひとかたまりで、まん中に置いてください。体や物が切れないように、まわりに少し緑の余白を残してください。');
    L.push('・服や持ち物に、背景と同じ緑色を使わないでください。');
  } else {
    L.push('・背景は緑一色（#00FF00）にしてください（あとで緑を自動で抜くためです）。グラデーションや模様にしないでください。');
    L.push('・影を背景に落とさないでください。');
    L.push('・飾りは1つだけ（または1かたまりだけ）を、まん中に置いてください。まわりに少し緑の余白を残してください。');
    L.push('・飾りそのものに、背景と同じ緑色を使わないでください。');
  }
  L.push('', '■ 大きさ（縦横の比）');
  const tname = tpl ? tpl.def.name : '';
  const fallback = kind === 'bg' ? '縦長（4:5）' : kind === 'person' ? '縦長（3:4）' : kind === 'scene' && mode === 'full' ? '横長（4:3）' : '正方形（1:1）';
  const own = /^(\d+):(\d+)$/.exec(String(ratio || ''));
  if (own) {
    L.push(`・${shape(Number(own[1]), Number(own[2]))}（${own[1]}:${own[2]}）で作ってください。`);
    L.push('・この比で、できるだけ大きく（長い辺が2000px以上）作ってください。');
    return `${L.join('\n')}\n`;
  }
  const slots = slotsFor(tpl, size, kind, mode);
  if (slots.length) {
    for (const f of slots) {
      const { w, h, label: lab } = f;
      if (w && h) {
        const r = nearRatio(w, h);
        L.push(`・「${tname}」の${lab}：${w}×${h}（${shape(w, h)}。${r.exact ? `比は ${r.text}` : `いちばん近い比は ${r.text}`}）`);
      } else L.push(`・「${tname}」の${lab}：${kind === 'person' ? '縦長（3:4）' : '正方形（1:1）'}`);
    }
    L.push('・この比で、できるだけ大きく（長い辺が2000px以上）作ってください。');
  } else {
    L.push(`・今の型（${tname}）には、${kname}の置き場がありません。${fallback}で作ってください。`);
  }
  return `${L.join('\n')}\n`;
}
