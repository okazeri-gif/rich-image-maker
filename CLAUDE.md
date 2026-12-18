# rich-image-maker（リッチ画像メーカー）

LINEのリッチ画像を、案件と型を選んで文言を打つだけで作る静的サイト（GitHub Pages。ビルドなし・サーバーなし）。
画面の「保存」は、ブラウザからこのリポジトリに直接コミットする（鍵は使う人のブラウザの中だけ。リポジトリ・ファイル・ログ・報告に鍵の値を書かない）。使い方は `manual.html`。

## 「pushして」と言われたら（素材・文言セットを足したとき）

1. `git pull --rebase`（**必ず守る**。Actions に加えて、画面の「保存」からもコミットが入る。手元が古いまま push しない）
2. `python3 scripts/build_manifest.py` を走らせる（`assets/manifest.json` を作り直す。手では書かない）
3. 文言セットを足した・変えたとき：`PW_DIR=playwright-coreを入れたフォルダ node scripts/render_presets.mjs`（`out/案件のid/名前.png` と `名前.jpg` を作る。新しい・変わったものだけ）
4. `git add -A && git commit && git push`
5. 文言セットを足したときは、開くリンクと画像のリンクを報告に書く：
   `https://okazeri-gif.github.io/rich-image-maker/?project=案件のid&preset=名前` ／ `…/out/案件のid/名前.png`（軽いほうは `名前.jpg`）

コミットのときにも `.githooks/pre-commit` が 2 と同じスクリプトを走らせる（`git config core.hooksPath .githooks` を1回だけ実行しておく）。
push のあとは GitHub Actions（`.github/workflows/manifest.yml`）が 2 と 3 を必ずやり直すので、手元で忘れても一覧と画像は合う
（手元で 3 までやっておけば、Actions は「最新です」で何も足さない。手元に playwright-core が無ければ 3 は Actions に任せてよい）。

## 画面からの保存（ブランドキット・素材・文言セット）

- 保存先は、手で置くときと同じ場所：`assets/案件のid/project.json`（ブランドキット）・`assets/案件のid/種類_年月日_番号.拡張子`（素材）・`assets/案件のid/fonts/`（自分の書体）・`assets/案件のid/presets/`（文言セット）。1回の保存＝1つのコミット（日本語のメッセージ）。
- 鍵＝fine-grained personal access token（このリポジトリだけ・Contents: Read and write）。画面の「設定」で登録（`app/github.js`）。鍵が無ければ、見る・試す・書き出すだけ。
- 保存した直後は、公開ページの更新（数分）を待たずに使える：ブラウザの中に写しを持ち（`app/local.js`）、一覧（manifest）に同じ中身の印（`sha`・`rev`）が出たら写しを捨てる（`app/repo.js`）。`manifest.json`・`_thumbs/`・`out/` は今までどおり Actions が作る。
- テストは本物に書き込まない・本物の API を呼ばない：`scripts/devserver.mjs` がリポジトリの写しと「にせのGitHub」（`/__gh/`）・「にせの Anthropic」（`/__an/`。決まった文を返す・わざと失敗も返せる）を配る（`scripts/uitest.mjs`・`scripts/check.mjs kit`／`manual`／`menu`）。向け先を変えられるのは手元（localhost）のときだけ（localStorage の `rim.gh`・`rim.an`）。

## 上のメニュー（グローバルメニュー）

- 並び：`[保存できます]` 背景・キャラクター生成 ｜ 型とサイズの足し方 ｜ キャラクターを入れる場所 ｜ 使い方 ｜ 設定（`index.html` の `<nav class="top-nav">`。幅が足りなければ2段に折れる）。
- 「型とサイズの足し方」「キャラクターを入れる場所」はポップアップ。文は `app/help.js` にまとめてある（司令塔が決めた文。言い回しを変えない）。「今ある型」は `templates/index.json` と各 `template.json` の `sizes` をその場で読む。
- 「キャラクターを入れる場所」の4つのボタンは、その場所へ飛んで2秒ほど枠を光らせる（`app/app.js` の `goPlace`・`openKit`・`flash`。ブランドキットの節は `#kitSec1`〜`#kitSec6`）。
- 型は画面からは足せない。足すときは下の「型」のとおり（司令塔が指示書を書く → CC が足す）。

## 背景・キャラクター生成（`#gen`）

- 流れ：音声入力で喋った文を入れる → Claude が「描いてほしいもの」に整える → 決まりをプログラムが足す → コピーして Gemini に貼る → できた絵を同じ画面の「＋ 素材を入れる」から入れる（`app/intake.js` の窓をそのまま使う）。
- 画面は `app/gen.js`。`<main>` と入れ替えて出す（`location.hash` が `#gen`。元の画面は隠すだけ＝入力中の中身は消えない。ブラウザの「戻る」でも戻れる）。
- **決まり（文字を入れない・緑の背景・大きさ・色）は Claude に書かせない。** `app/gemini.js` の `geminiText` が足す（`want`＝描いてほしいもの・`ratio`＝自分で選んだ比・`mode`＝場面のイラストの使い方 を渡す。渡さなければ、ブランドキットの「Geminiに渡す文をコピー」と同じ文）。
- 作るもの：背景／人物・キャラ／場面のイラスト（切り抜いて使う＝緑の背景／四角い絵のまま使う＝背景つき）／飾り。大きさ：「型に合わせる」（型の `box` から比）／「自分で選ぶ」。
- Claude を呼ぶのは `app/claude.js`（ブラウザから Messages API を直接。`anthropic-dangerous-direct-browser-access: true` のヘッダーが要る。サーバーは無い）。モデルは頭の定数 `MODEL` の1行だけ。
- Claude の鍵（Anthropic の API キー）：「設定」の下の欄で登録。ブラウザの中（localStorage の `rim.claude`）だけ。GitHub の鍵（`rim.token`）とは別。**鍵の値を、リポジトリ・ファイル・ログ・報告に書かない。**
- 鍵が無いとき：入れた文をそのまま差し込む（案内を出す）。失敗したとき：理由を日本語で1行出して［入れた文をそのまま使う］（黙って切り替えない）。
- 最近作ったプロンプト：直近10件を localStorage（`rim.gen.history`）に。リポジトリには保存しない。

## 文言セット

- 置き場：`assets/案件のid/presets/名前.json`。書き方は `docs/文言セットの作り方.md`（司令塔が手で書ける）。
- 開く：`?project=案件のid&preset=名前`。画面の「保存した文言」のプルダウンにも出る。画面の「この内容を文言セットとして保存」でも作れる（名前は日本語でよい。ファイル名は自動）。
- 名前を変える：プルダウンの横の「名前を変える」。ファイルの `title` だけを書きかえる（ファイル名＝id・中身・リンク・`out/` の画像はそのまま。`out/stamps.json` の印は `title` をぬいて作るので、名前だけでは作り直さない）。いまの中身を GitHub から読む（`app/github.js` の `readText`。公開ページ・ブラウザの覚えは使わない）ので、保存した直後でも安全。読めなければ保存しない。
- できあがりの画像：`out/案件のid/名前.png` と `名前.jpg`（`scripts/render_presets.mjs` と Actions。手で作らない・消さない。印は `out/stamps.json`）。

## トンマナ（案件ごとに固定）

- 型＝骨組み（位置・大きさ・余白）。案件＝トンマナ（色・文字の飾り方・帯・カード・ボタン・札・背景の飾り・書体）。
- 置き場：`assets/案件のid/project.json` の `"tone"`（色・書体・部品の見た目）と `"kit"`（いつも使うロゴ・絵柄の説明・自分の書体）。画面の「ブランドキット」で変えて保存できる（`app/kit.js`）。書き方と選べる見た目は `docs/トンマナの作り方.md`。部品の見た目そのものは `app/tone.js`。選べる書体は `app/fonts.js`。
- 型に色や飾りを直に書かない。`t-` で始まる部品のクラスを付けて、案件のトンマナを着る（`docs/型の作り方.md` の3）。
- アジセラは固定投稿のバナー（`docs/ref/ajisera_kotei-banner.jpg`）に合わせたオレンジ×金×紺。BIBIはピンク×金。

## 文字の飾り

- 画面：入力欄で文字を選んで「文字の飾り」のボタン（強調・太字・下線・色・大きさ・飾りを消す）。入力欄に記号は見えない。
- 文言セットの中：`**強調**` `__下線__` `{太:語}` `{小:語}` `{大:語}` `{特大:語}` `{main:語}` `{#CE0505:語}`（`docs/文言セットの作り方.md`）。記法は `app/rich.js`。

## 素材の決まり

- 置き場：`assets/案件のid/`。フォルダを作って画像を入れるだけで案件になる（`project.json` が無ければ既定の色）。
- 種類はファイル名の頭：`bg_`＝背景／`person_`＝人物／`deco_`＝飾り／`logo_`＝ロゴ。頭が無ければ自動で推定。画面の「＋ 素材を入れる」（ドラッグ・貼り付け）から入れると、名前は自動で付く。
- 人物の背景が緑一色なら、ブラウザが表示のときに自動で透明にする（透明PNGを別に作って置く必要はない）。
- 対応する形式：jpg・png・webp（ロゴは svg も）。画面から入れた画像は、長い辺が2500pxを超えると縮めて保存する。
- 選ぶ画面の小さな画像（サムネイル）は `assets/案件のid/_thumbs/` に自動で作られる（`build_manifest.py` と Actions。手で作らない・消さない）。人物は緑を抜いた見た目。

## 型

- 型を足す＝`templates/型のid/` を置く＋`templates/index.json` に1行。`app/` は触らない。書き方は `docs/型の作り方.md`。
- 3つの特徴カード型に `link`（カードの間の矢印）・`note`（下の注記）、特典の一覧型に `note` を足した（2026-12-18）
- 「2 型とサイズ」の小さな絵は、今選んでいる案件のトンマナでその場で描く（`app/app.js` の `drawThumbs`。見本の文言・素材なし）。`templates/型のid/thumb.png` は、描けるまで・描けなかったときの代わり。

## 作り

- `app/engine.js` 型の読み込み・差し込み・自動縮小 ／ `app/tone.js` トンマナ（部品の見た目のCSS・背景の飾り） ／ `app/fonts.js` 選べる書体・自分の書体 ／ `app/rich.js` 文字の飾りの記法 ／ `app/images.js` 素材の読み込み・緑抜き ／ `app/export.js` PNG・JPEGの書き出し ／ `app/app.js` 画面
- `app/gen.js` 背景・キャラクター生成の画面 ／ `app/claude.js` Claude を呼ぶ（鍵・モデル） ／ `app/help.js` 上のメニューのポップアップの文
- `app/kit.js` ブランドキット ／ `app/intake.js` 素材を入れる窓 ／ `app/gemini.js` Geminiに渡す文（決まりを足す） ／ `app/github.js` GitHubへの保存（鍵） ／ `app/local.js` 手元の写し ／ `app/repo.js` 案件の一覧（公開ページ＋写し） ／ `app/ui.js` 聞く窓
- 右の画像を押すと左の入力欄へ飛ぶ：`app/app.js` の「右の画像を押すと、左の入力欄へ飛ぶ」（押した所から親へたどって `data-f`、写真・ロゴは `data-img`。文字が先。乗せたときの枠は `#stageBox` に重ねる別の要素で、`.ri-root` の中は触らない＝書き出しは変わらない）
- 型には、ロゴの置き場（`logo`。初めは「なし」）と、素材の差し込み口の大きさ（`box`。Geminiに渡す文に使う）がある（`docs/型の作り方.md`）
- 型は6つ：告知型・特典の一覧型・3つの特徴カード型・イベント告知（`event-multi`）・横長バナー（`banner-wide`）・リッチメニュー（`menu-2x2`。2500×1686・JPEGは1MB以下に自動調整・タップの範囲の表が出る）
- 見た目の確認：`scripts/check.mjs`（`_check/` に書き出す。`_check/` はコミットしない。`long`＝2倍の文言／`colors`＝色3通り／`empty`＝任意の項目を空／`new`＝型4〜6の見本を `docs/check/` に／`tone`＝トンマナと文字の飾りの見本を `docs/check/` に。`PROJECT=案件のid` でその案件のトンマナで見る）
- `scripts/render_presets.mjs` 文言セットを実寸のPNGとJPEGにして `out/` に置く（配るサーバーは中で立てる）
- 画面の操作の確認：`scripts/uitest.mjs`（クリック・入力・ドラッグ・ダウンロード・文言セット・保存を実際にやる。配るサーバーは中で立てる。`BASE=公開URL` で公開先にも使える＝そのときは保存の確認はしない）
- 上のメニュー・ポップアップ・生成の画面・設定の窓・型の小さな絵の見本：`scripts/check.mjs menu`（`docs/check/` に出る）
- ブランドキットまわりの見本：`scripts/check.mjs kit`（`docs/check/` に出る）／マニュアルの画面の写し：`scripts/check.mjs manual`（`docs/manual/` に出る）
- 直す前と後を並べた画像：`BASE_OLD=直す前を配っているURL node scripts/check.mjs finish`（`docs/check/` に出る）
- 司令塔に見せる画像は `docs/check/` に置く（Pages で見える）
