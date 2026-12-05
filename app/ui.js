// 画面の小さな道具：要素を作る h()・聞く窓（はい／いいえ・名前を打つ）
export const $ = (s, el = document) => el.querySelector(s);
export const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
};
export const clone = (v) => JSON.parse(JSON.stringify(v));

// 画面のまん中に出す窓。body＝中身の要素。戻り値の close(値) で閉じる。done＝閉じたときの値
export function modal(title, body, { wide = false, id = '' } = {}) {
  let finish;
  const done = new Promise((r) => { finish = r; });
  const box = h('div', { class: `modal-box ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title, id: id || null }, h('h3', {}, title), body);
  const back = h('div', { class: 'modal-back' }, box);
  const close = (v) => { back.remove(); document.removeEventListener('keydown', key); finish(v); };
  const key = (e) => { if (e.key === 'Escape') close(null); };
  document.addEventListener('keydown', key);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
  document.body.append(back);
  return { box, close, done };
}

// 「はい／いいえ」を聞く。buttons＝[[値, 文字, 見た目（'main'・'danger'・''）]]。閉じた・やめたは null
export function ask(title, message, buttons = [['ok', 'はい', 'main'], [null, 'やめる', '']]) {
  const body = h('div', {});
  const m = modal(title, body, { id: 'askBox' });
  for (const line of [].concat(message)) body.append(typeof line === 'string' ? h('p', { class: 'modal-msg' }, line) : line);
  body.append(h('div', { class: 'modal-btns' }, buttons.map(([v, lab, cls]) => h('button', { type: 'button', class: `mini ${cls === 'main' ? '' : cls === 'danger' ? 'danger' : 'ghost'}`, dataset: { v: String(v) }, onclick: () => m.close(v) }, lab))));
  return m.done;
}

// 1行の文字を聞く。やめたは null。空は null（empty:true なら '' を返して閉じる）
export function askText(title, message, { value = '', placeholder = '', ok = '決める', empty = false } = {}) {
  const input = h('input', { type: 'text', class: 'modal-input', placeholder, spellcheck: 'false' });
  input.value = value;
  const body = h('div', {}, h('p', { class: 'modal-msg' }, message), input);
  const m = modal(title, body, { id: 'askBox' });
  const go = () => { const v = input.value.trim(); if (v || empty) m.close(v); else input.focus(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) go(); });
  body.append(h('div', { class: 'modal-btns' }, h('button', { type: 'button', class: 'mini', dataset: { v: 'ok' }, onclick: go }, ok), h('button', { type: 'button', class: 'mini ghost', onclick: () => m.close(null) }, 'やめる')));
  setTimeout(() => input.focus(), 0);
  return m.done;
}
