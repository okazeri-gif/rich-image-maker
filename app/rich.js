// 文字の飾り。文言は「記号つきの文字」で持つ（文言セットに人が手で書ける形）。
//   **語**＝強調 ／ __語__＝下線 ／ {太:語}＝太字 ／ {小:語} {大:語} {特大:語}＝大きさ
//   {main:語} {accent:語} … ＝案件のトンマナの色 ／ {#CE0505:語}＝ほかの色
// 入れ子にできる（例：{大:**語**}）。画面の入力欄では記号は見えず、ボタンで付け外しする（app/app.js）。

export const SIZES = { s: 0.8, l: 1.25, xl: 1.6 };            // その欄の標準に対して何倍か
const SIZE_NAMES = { 小: 's', 大: 'l', 特大: 'xl', s: 's', l: 'l', xl: 'xl' };
const SIZE_OUT = { s: '小', l: '大', xl: '特大' };
export const TONE_COLORS = ['main', 'accent', 'text', 'em', 'band', 'deep', 'badge'];
const BOOL_NAMES = { 太: 'b', 太字: 'b', b: 'b', 下線: 'ul', ul: 'ul', 強調: 'em', em: 'em' };
const HEX = /^#[0-9a-f]{6}$/i;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// {名前: の「名前」が何の飾りか。知らない名前なら null（そのままの文字として出す）
function braceMark(name) {
  const n = name.trim();
  if (BOOL_NAMES[n]) return { k: BOOL_NAMES[n] };
  if (SIZE_NAMES[n]) return { k: 'size', v: SIZE_NAMES[n] };
  if (HEX.test(n)) return { k: 'color', v: n.toLowerCase() };
  if (TONE_COLORS.includes(n)) return { k: 'color', v: n };
  return null;
}

// 記号つきの文字 → 木（{t:'text',v} と {t:'m',k,v,kids} の並び）。閉じていない記号は、そのままの文字に戻す
export function parse(text) {
  const src = String(text == null ? '' : text).replace(/＊＊/g, '**').replace(/＿＿/g, '__').replace(/\r\n?/g, '\n');
  const root = { kids: [] };
  let stack = [root];
  const top = () => stack[stack.length - 1];
  const put = (v) => {
    const k = top().kids;
    if (k.length && k[k.length - 1].t === 'text') k[k.length - 1].v += v; else k.push({ t: 'text', v });
  };
  // 閉じなかった飾りを、開きの記号＋中身に戻す
  const unwind = (to) => {
    while (stack.length > to) {
      const n = stack.pop();
      const p = top().kids;
      p.pop();
      const before = p.length && p[p.length - 1].t === 'text' ? p.pop().v : '';
      p.push({ t: 'text', v: before + n.open });
      for (const kid of n.kids) {
        if (kid.t === 'text') put(kid.v); else p.push(kid);
      }
    }
  };
  const open = (mark, lit) => { const n = { t: 'm', ...mark, kids: [], open: lit }; top().kids.push(n); stack.push(n); };
  const re = /\*\*|__|\{([^{}:\n]{1,12}):|\}|\n/g;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) put(src.slice(last, m.index));
    last = re.lastIndex;
    const tok = m[0];
    if (tok === '\n') { unwind(1); put('\n'); continue; }
    if (tok === '**' || tok === '__') {
      const k = tok === '**' ? 'em' : 'ul';
      const at = stack.findIndex((n) => n.k === k && n.open === tok);
      if (at > 0) { unwind(at + 1); stack.pop(); } else open({ k }, tok);
      continue;
    }
    if (tok === '}') {
      let at = -1;
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].open[0] === '{') { at = i; break; }
      if (at > 0) { unwind(at + 1); stack.pop(); } else put('}');
      continue;
    }
    const mark = braceMark(m[1]);
    if (mark) open(mark, tok); else put(tok);
  }
  if (last < src.length) put(src.slice(last));
  unwind(1);
  return root.kids;
}

// 木 → 画像の中のHTML。opts.emUl＝この欄の強調には下線も付ける（型の template.json の "emUnderline"）
export function toHtml(text, opts = {}) {
  const walk = (nodes) => nodes.map((n) => {
    if (n.t === 'text') return esc(n.v).replace(/\n/g, '<br>');
    const inner = walk(n.kids);
    if (n.k === 'em') return `<span class="em${opts.emUl ? ' ul' : ''}"><span class="em-t">${inner}</span></span>`;
    if (n.k === 'ul') return `<span class="mk ul">${inner}</span>`;
    if (n.k === 'b') return `<span class="b">${inner}</span>`;
    if (n.k === 'size') return `<span class="sz" style="--k:${SIZES[n.v]}">${inner}</span>`;
    if (n.k === 'color') return `<span class="c" style="--c:${HEX.test(n.v) ? n.v : `var(--c-${n.v})`}">${inner}</span>`;
    return inner;
  }).join('');
  return walk(parse(text));
}

// 木 → 同じ飾りが続く文字のかたまりの並び [{text, em, b, ul, color, size}]
export function toRuns(text) {
  const runs = [];
  const walk = (nodes, at) => {
    for (const n of nodes) {
      if (n.t === 'text') { if (n.v) runs.push({ ...at, text: n.v }); continue; }
      const next = { ...at };
      if (n.k === 'size' || n.k === 'color') next[n.k] = n.v; else next[n.k] = true;
      walk(n.kids, next);
    }
  };
  walk(parse(text), {});
  return runs;
}

const KEYS = ['size', 'color', 'ul', 'b', 'em']; // 外側から包む順
const wrap = (k, v, inner) => {
  if (k === 'em') return `**${inner}**`;
  if (k === 'ul') return `__${inner}__`;
  if (k === 'b') return `{太:${inner}}`;
  if (k === 'size') return `{${SIZE_OUT[v]}:${inner}}`;
  return `{${v}:${inner}}`;
};
// かたまりの並び → 記号つきの文字。同じ飾りが続くところは、まとめて1回で包む（行はまたがない）
export function fromRuns(runs) {
  const cells = [];
  for (const r of runs) {
    const parts = String(r.text).split('\n');
    parts.forEach((p, i) => {
      if (i) cells.push({ nl: true });
      if (p) cells.push({ ...r, text: p });
    });
  }
  const emit = (i, j, active) => {
    let out = '';
    let pos = i;
    while (pos < j) {
      const c = cells[pos];
      let best = null, bestEnd = pos;
      for (const k of KEYS) {
        if (active.includes(k) || !c[k]) continue;
        let e = pos;
        while (e < j && !cells[e].nl && cells[e][k] === c[k]) e++;
        if (e > bestEnd) { best = k; bestEnd = e; }
      }
      if (!best) { out += c.text; pos++; continue; }
      out += wrap(best, c[best], emit(pos, bestEnd, [...active, best]));
      pos = bestEnd;
    }
    return out;
  };
  let out = '';
  let s = 0;
  for (let i = 0; i <= cells.length; i++) {
    if (i === cells.length || cells[i].nl) {
      out += emit(s, i, []);
      if (i < cells.length) out += '\n';
      s = i + 1;
    }
  }
  return out;
}

// 飾りを抜いた、ただの文字
export const plain = (text) => toRuns(text).map((r) => r.text).join('');
