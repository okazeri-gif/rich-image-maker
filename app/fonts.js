// 書体。選べる書体の一覧・Google Fonts から読む太さの決め方・自分で入れた書体の読み込み。
// 書体を足すときは、下の FONTS に1行足す（太さは Google Fonts にあるものだけを書く）。

// name＝Google Fonts の名前。w＝ある太さ。say＝Geminiに伝えるときの言い方
export const FONTS = [
  { name: 'Noto Sans JP', w: [400, 500, 700, 900], say: '極太のゴシック体' },
  { name: 'Noto Serif JP', w: [400, 500, 700, 900], say: '太い明朝体', serif: true },
  { name: 'M PLUS Rounded 1c', w: [400, 500, 700, 800, 900], say: '太い丸ゴシック体' },
  { name: 'Zen Maru Gothic', w: [400, 500, 700, 900], say: '太い丸ゴシック体' },
  { name: 'Zen Kaku Gothic New', w: [400, 500, 700, 900], say: '角ばった太いゴシック体' },
  { name: 'M PLUS 1p', w: [400, 500, 700, 800, 900], say: 'すっきりした太いゴシック体' },
  { name: 'Dela Gothic One', w: [400], say: '極太でどっしりしたデザインゴシック体' },
  { name: 'Mochiy Pop One', w: [400], say: '丸くて太いポップな書体' },
  { name: 'RocknRoll One', w: [400], say: '勢いのある太いポップな書体' },
  { name: 'Potta One', w: [400], say: '筆で書いたような太い手書きの書体' },
  { name: 'Reggae One', w: [400], say: '角ばって力強いデザイン書体' },
  { name: 'Rampart One', w: [400], say: '立体的なふちどりの書体' },
  { name: 'Yusei Magic', w: [400], say: 'マジックで書いたような手書きの書体' },
  { name: 'Kosugi Maru', w: [400], say: 'やさしい丸ゴシック体' },
  { name: 'Zen Antique', w: [400], say: '太いアンティーク調の明朝体', serif: true },
  { name: 'Kaisei Decol', w: [400, 500, 700], say: '飾りのある太い明朝体', serif: true },
  { name: 'Shippori Mincho B1', w: [400, 500, 700, 800], say: '上品な太い明朝体', serif: true },
];
const BY_NAME = new Map(FONTS.map((f) => [f.name, f]));
export const fontInfo = (name) => BY_NAME.get(name) || null;
// 足りない字が出たときの受け皿（どの書体を選んでも、これは必ず読み込む）
export const FALLBACK = 'Noto Sans JP';

// CSS の font-family に書く形。書体に無い字は Noto Sans JP で出す（端末ごとに字が変わらないように）
export function stack(name) {
  const f = fontInfo(name);
  if (name === 'Noto Sans JP') return '"Noto Sans JP",sans-serif';
  if (name === 'Noto Serif JP') return '"Noto Serif JP",serif';
  return `"${name}","${FALLBACK}",${f && f.serif ? 'serif' : 'sans-serif'}`;
}

const near = (list, w) => list.reduce((b, x) => (Math.abs(x - w) < Math.abs(b - w) || (Math.abs(x - w) === Math.abs(b - w) && x > b) ? x : b), list[0]);

// { 書体の名前: [ほしい太さ] } → Google Fonts のCSSのURL。その書体にある太さだけを頼む（無い太さを頼むと全部が読めなくなる）。
// 一覧に無い名前（自分で入れた書体）は頼まない
export function googleUrl(fonts) {
  const fam = [];
  for (const [name, ws] of Object.entries(fonts || {})) {
    const f = fontInfo(name);
    if (!f) continue;
    const want = [...new Set([...ws].map((w) => near(f.w, w)))].sort((a, b) => a - b);
    fam.push(`family=${name.trim().replace(/ /g, '+')}:wght@${want.join(';')}`);
  }
  return fam.length ? `https://fonts.googleapis.com/css2?${fam.join('&')}&display=swap` : '';
}

// 太さが1つしか無い書体は「どの太さでもこの字」と宣言し直す。
// そのままだと、太字の指定に合わせてブラウザが勝手に字を太らせ（にじんだ太字）、画面と書き出しで見た目がずれる
export function fixSingleWeight(css) {
  return css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
    const fam = (/font-family:\s*['"]?([^;'"]+)['"]?/.exec(block) || [])[1];
    const f = fam && fontInfo(fam.trim());
    return f && f.w.length === 1 ? block.replace(/font-weight:\s*\d+\s*;/, 'font-weight: 100 900;') : block;
  });
}

// ---------- 自分で入れた書体（assets/案件のid/fonts/ に置いたファイル） ----------
export const FONT_EXT = { ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' };
export const fontFormat = (file) => FONT_EXT[(String(file).split('.').pop() || '').toLowerCase()] || '';
// list＝[{ family, url }]。1つのファイルを全部の太さに使う
export function customCss(list) {
  return (list || []).map((f) => `@font-face{font-family:"${f.family}";font-style:normal;font-weight:100 900;font-display:swap;src:url("${f.url}") format("${fontFormat(f.file || f.url) || 'woff2'}");}`).join('\n');
}

// ---------- 選ぶ画面で、名前をその書体の見た目で出す ----------
// 名前の文字ぶんだけの小さなフォントを読む。本物と混ざらないよう、別の名前（"pv 書体名"）で登録する
export const SAMPLE = 'あア漢字123';
let previewP = null;
export function loadPreviews() {
  if (!previewP) {
    const text = [...new Set(FONTS.map((f) => f.name).join('') + SAMPLE)].join('');
    const url = `https://fonts.googleapis.com/css2?${FONTS.map((f) => `family=${f.name.replace(/ /g, '+')}:wght@${near(f.w, 900)}`).join('&')}&text=${encodeURIComponent(text)}`;
    previewP = fetch(url).then((r) => (r.ok ? r.text() : '')).then((css) => {
      const st = document.createElement('style');
      st.dataset.riFontPreview = '';
      st.textContent = css.replace(/font-family:\s*'([^']+)'/g, "font-family: 'pv $1'").replace(/font-weight:\s*\d+\s*;/g, 'font-weight: 100 900;');
      document.head.appendChild(st);
    }).catch(() => {});
  }
  return previewP;
}
