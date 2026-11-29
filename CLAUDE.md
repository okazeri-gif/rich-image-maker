# rich-image-maker（リッチ画像メーカー）

LINEのリッチ画像を、案件と型を選んで文言を打つだけで作る静的サイト（GitHub Pages。ビルドなし・サーバーなし・鍵なし）。

## 「pushして」と言われたら（素材・文言セットを足したとき）

1. `git pull --rebase`（Actions がコミットを足していることがある）
2. `python3 scripts/build_manifest.py` を走らせる（`assets/manifest.json` を作り直す。手では書かない）
3. 文言セットを足した・変えたとき：`PW_DIR=playwright-coreを入れたフォルダ node scripts/render_presets.mjs`（`out/案件のid/名前.png` と `名前.jpg` を作る。新しい・変わったものだけ）
4. `git add -A && git commit && git push`
5. 文言セットを足したときは、開くリンクと画像のリンクを報告に書く：
   `https://okazeri-gif.github.io/rich-image-maker/?project=案件のid&preset=名前` ／ `…/out/案件のid/名前.png`（軽いほうは `名前.jpg`）

コミットのときにも `.githooks/pre-commit` が 2 と同じスクリプトを走らせる（`git config core.hooksPath .githooks` を1回だけ実行しておく）。
push のあとは GitHub Actions（`.github/workflows/manifest.yml`）が 2 と 3 を必ずやり直すので、手元で忘れても一覧と画像は合う
（手元で 3 までやっておけば、Actions は「最新です」で何も足さない。手元に playwright-core が無ければ 3 は Actions に任せてよい）。

## 文言セット

- 置き場：`assets/案件のid/presets/名前.json`。書き方は `docs/文言セットの作り方.md`（司令塔が手で書ける。画面の「この内容を文言セットとして書き出す」でも作れる）。
- 開く：`?project=案件のid&preset=名前`。画面の「保存した文言」のプルダウンにも出る。
- できあがりの画像：`out/案件のid/名前.png` と `名前.jpg`（`scripts/render_presets.mjs` と Actions。手で作らない・消さない。印は `out/stamps.json`）。

## トンマナ（案件ごとに固定）

- 型＝骨組み（位置・大きさ・余白）。案件＝トンマナ（色・文字の飾り方・帯・カード・ボタン・札・背景の飾り・書体）。
- 置き場：`assets/案件のid/project.json` の `"tone"`。書き方と選べる見た目は `docs/トンマナの作り方.md`。部品の見た目そのものは `app/tone.js`。
- 型に色や飾りを直に書かない。`t-` で始まる部品のクラスを付けて、案件のトンマナを着る（`docs/型の作り方.md` の3）。
- アジセラは固定投稿のバナー（`docs/ref/ajisera_kotei-banner.jpg`）に合わせたオレンジ×金×紺。BIBIはピンク×金。

## 文字の飾り

- 画面：入力欄で文字を選んで「文字の飾り」のボタン（強調・太字・下線・色・大きさ・飾りを消す）。入力欄に記号は見えない。
- 文言セットの中：`**強調**` `__下線__` `{太:語}` `{小:語}` `{大:語}` `{特大:語}` `{main:語}` `{#CE0505:語}`（`docs/文言セットの作り方.md`）。記法は `app/rich.js`。

## 素材の決まり

- 置き場：`assets/案件のid/`。フォルダを作って画像を入れるだけで案件になる（`project.json` が無ければ既定の色）。
- 種類はファイル名の頭：`bg_`＝背景／`person_`＝人物／`deco_`＝飾り。頭が無ければ自動で推定。
- 人物の背景が緑一色なら、ブラウザが表示のときに自動で透明にする（透明PNGを別に作って置く必要はない）。
- 対応する形式：jpg・png・webp。
- 選ぶ画面の小さな画像（サムネイル）は `assets/案件のid/_thumbs/` に自動で作られる（`build_manifest.py` と Actions。手で作らない・消さない）。人物は緑を抜いた見た目。

## 型

- 型を足す＝`templates/型のid/` を置く＋`templates/index.json` に1行。`app/` は触らない。書き方は `docs/型の作り方.md`。

## 作り

- `app/engine.js` 型の読み込み・差し込み・自動縮小 ／ `app/tone.js` トンマナ（部品の見た目のCSS・背景の飾り） ／ `app/rich.js` 文字の飾りの記法 ／ `app/images.js` 素材の読み込み・緑抜き ／ `app/export.js` PNG・JPEGの書き出し ／ `app/app.js` 画面
- 型は6つ：告知型・特典の一覧型・3つの特徴カード型・イベント告知（`event-multi`）・横長バナー（`banner-wide`）・リッチメニュー（`menu-2x2`。2500×1686・JPEGは1MB以下に自動調整・タップの範囲の表が出る）
- 見た目の確認：`scripts/check.mjs`（`_check/` に書き出す。`_check/` はコミットしない。`long`＝2倍の文言／`colors`＝色3通り／`empty`＝任意の項目を空／`new`＝型4〜6の見本を `docs/check/` に／`tone`＝トンマナと文字の飾りの見本を `docs/check/` に。`PROJECT=案件のid` でその案件のトンマナで見る）
- `scripts/render_presets.mjs` 文言セットを実寸のPNGとJPEGにして `out/` に置く（配るサーバーは中で立てる）
- 画面の操作の確認：`scripts/uitest.mjs`（クリック・入力・ドラッグ・ダウンロード・文言セットを実際にやる。`BASE=公開URL` で公開先にも使える）
- 直す前と後を並べた画像：`BASE_OLD=直す前を配っているURL node scripts/check.mjs finish`（`docs/check/` に出る）
- 司令塔に見せる画像は `docs/check/` に置く（Pages で見える）
