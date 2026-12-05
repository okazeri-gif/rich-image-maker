// Claude を呼ぶ（「背景・キャラクター生成」で、音声入力の文を「描いてほしいもの」の説明に整える）。
// ブラウザから Anthropic の Messages API を直接呼ぶ。サーバーは無い。
// 鍵（Anthropic の API キー）は、「設定」で貼ったブラウザの中（localStorage）だけに置く。リポジトリ・ファイル・ログには書かない。
// 鍵を送る先は api.anthropic.com だけ。
// 公式の説明書（2026-12-05 に確かめた）：
//   ブラウザから直接呼ぶときのヘッダー … https://platform.claude.com/docs/en/manage-claude/authentication#browser-based-applications
//   モデルの名前と料金 … https://platform.claude.com/docs/en/about-claude/models/overview

// 使うモデル。変えるのはこの1行だけ（速くて安いほうにするなら 'claude-haiku-5-5'）
export const MODEL = 'claude-sonnet-5-5';

const KEY = 'rim.claude';
const VERSION = '2026-10-21';
const DEFAULT = { api: 'https://api.anthropic.com' };
const isLocal = () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

// 向け先。手元（localhost）のときだけ、テスト用に localStorage の rim.an で変えられる（にせの Anthropic）。
// 公開ページでは向け先を変えられない（鍵をよそへ送らせないため）。
export function target() {
  const t = { ...DEFAULT };
  if (isLocal()) {
    try { Object.assign(t, JSON.parse(localStorage.getItem('rim.an') || '{}')); } catch (e) { /* 書きまちがいは無視 */ }
  }
  return t;
}

export function getKey() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
export function setKey(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* 覚えられないブラウザ */ } }
export const hasKey = () => !!getKey();

// kind：auth＝鍵がちがう／cors＝この組織はブラウザから呼べない／money＝残高・上限／busy＝混んでいる／net＝通信できない／refusal＝Claudeが断った／bad＝そのほか
export class ClaudeError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}
const MSG = {
  none: 'Claude の鍵が未登録です。「設定」で登録してください。',
  auth: 'Claude の鍵がちがうか、使えなくなっています。「設定」で登録し直してください。',
  cors: 'この鍵の組織の設定では、ブラウザから直接 Claude を呼べません（データを残さない設定などのため）。',
  perm: 'この Claude の鍵では、このモデルを使えません。鍵の権限を確かめてください。',
  money: 'Claude の残高が足りないか、使える上限に達しています。Claude Console の「Billing」を確かめてください。',
  busy: 'Claude が混んでいます。少し待ってから、もう一度押してください。',
  net: 'Claude につながりませんでした。ネットの接続を確かめて、もう一度押してください。',
  refusal: 'この内容では、Claude が文を作れませんでした。',
  empty: 'Claude から文が返ってきませんでした。もう一度押してください。',
  bad: 'Claude が受けつけませんでした。',
};
const err = (kind, extra = '') => new ClaudeError(`${MSG[kind]}${extra}`, kind);

async function call(body, key = getKey()) {
  if (!key) throw err('none');
  let r;
  try {
    r = await fetch(`${target().api}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': VERSION,
        // ブラウザから直接呼ぶときに要るヘッダー（これが無いと断られる）
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch (e) { throw err('net'); }
  if (r.ok) {
    try { return await r.json(); } catch (e) { throw err('empty'); }
  }
  let type = '', message = '';
  try { const j = await r.json(); type = (j.error && j.error.type) || ''; message = (j.error && j.error.message) || ''; } catch (e) { /* 読めなくても、番号で分ける */ }
  const low = message.toLowerCase();
  if (r.status === 401) throw err(/^CORS requests are not allowed/i.test(message) ? 'cors' : 'auth');
  if (r.status === 402 || type === 'billing_error' || low.includes('credit balance') || low.includes('spend limit')) throw err('money');
  if (r.status === 403 || r.status === 404) throw err('perm');
  if (r.status === 429) throw err(low.includes('spend') || low.includes('usage limit') ? 'money' : 'busy');
  if (r.status >= 500) throw err('busy');
  throw err('bad', `（${r.status}${type ? `・${type}` : ''}）`);
}

// 鍵が使えるかを確かめる（登録するときに1回だけ。ごく短い文を1つ送る）
export async function checkKey(key) {
  await call({ model: MODEL, max_tokens: 16, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'OK とだけ返してください。' }] }, key);
  return true;
}

const SYSTEM = `あなたは、画像生成AI（Gemini）に渡す「描いてほしいもの」の説明を書く係です。

入力は、人が音声入力で話した文です。言い直し・誤変換・独り言が混ざっています。そのまま写さず、何を描いてほしいのかという意図をくんで、整えてください。

出すのは「描いてほしいもの」の説明だけです。前置き・あいさつ・見出し・しめの言葉は書きません。「文字を入れない」「背景を緑にする」「大きさ」「色」などの決まりは、あとでプログラムが足すので、書きません。

書く中身：
・主役（だれ・何）
・ポーズ・表情・動き
・持ち物・小道具
・場所や時間（「背景なし」の種類のときは書かない。背景は別に用意するためです）
・構図（どこから見るか。全身か上半身か）
・絵柄（「絵柄・キャラの説明」があれば、それに合わせる）
・雰囲気

入力に無いことを、勝手に足しすぎないでください。絵を描くのに足りない所だけ、自然な形で補います。

実在の人物の名前・ブランドの名前・既存のキャラクターの名前が入力にあったら、名前は出さずに、見た目の説明に言いかえてください。

日本語の箇条書き（行の頭は「・」）で、全部で200〜400字くらいにしてください。`;

// 音声入力の文を、「描いてほしいもの」の説明に整える。
// text＝入れた文。kindName＝作るものの名前。noBg＝背景なし（緑の背景で切り抜いて使う種類）。art＝絵柄・キャラの説明
export async function polish({ text, kindName, noBg, art }) {
  const user = [
    `【作るもの】${kindName}（${noBg ? '背景なし。あとで切り抜いて使う' : '背景つき'}）`,
    '',
    '【絵柄・キャラの説明】',
    (art || '').trim() || '（なし）',
    '',
    '【音声入力の文】',
    String(text).trim(),
  ].join('\n');
  const res = await call({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: 'low' },
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  });
  if (res.stop_reason === 'refusal') throw err('refusal');
  const out = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!out) throw err('empty');
  return out;
}
