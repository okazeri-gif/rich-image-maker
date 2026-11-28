# rich-image-maker（リッチ画像メーカー）

LINEのリッチ画像を、案件と型を選んで文言を打つだけで作る静的サイト（GitHub Pages。ビルドなし・サーバーなし・鍵なし）。

## 「pushして」と言われたら（素材を足したとき）

1. `python3 scripts/build_manifest.py` を走らせる（`assets/manifest.json` を作り直す。手では書かない）
2. `git add -A && git commit && git push`

コミットのときにも `.githooks/pre-commit` が同じスクリプトを走らせる（`git config core.hooksPath .githooks` を1回だけ実行しておく）。
push のあとは GitHub Actions（`.github/workflows/manifest.yml`）が必ず作り直すので、手元で忘れても一覧は合う。
Actions がコミットを足すことがあるので、push の前に `git pull --rebase` する。

## 素材の決まり

- 置き場：`assets/案件のid/`。フォルダを作って画像を入れるだけで案件になる（`project.json` が無ければ既定の色）。
- 種類はファイル名の頭：`bg_`＝背景／`person_`＝人物／`deco_`＝飾り。頭が無ければ自動で推定。
- 人物の背景が緑一色なら、ブラウザが表示のときに自動で透明にする（透明PNGを別に作って置く必要はない）。
- 対応する形式：jpg・png・webp。
- 選ぶ画面の小さな画像（サムネイル）は `assets/案件のid/_thumbs/` に自動で作られる（`build_manifest.py` と Actions。手で作らない・消さない）。人物は緑を抜いた見た目。

## 型

- 型を足す＝`templates/型のid/` を置く＋`templates/index.json` に1行。`app/` は触らない。書き方は `docs/型の作り方.md`。

## 作り

- `app/engine.js` 型の読み込み・差し込み・自動縮小 ／ `app/images.js` 素材の読み込み・緑抜き ／ `app/export.js` PNGの書き出し ／ `app/app.js` 画面
- 見た目の確認：`scripts/check.mjs`（`_check/` に書き出す。`_check/` はコミットしない）
- 画面の操作の確認：`scripts/uitest.mjs`（クリック・入力・ドラッグ・ダウンロードを実際にやる。`BASE=公開URL` で公開先にも使える）
- 司令塔に見せる画像は `docs/check/` に置く（Pages で見える）
