# Record

- 版: 0.34.0（案）。`package.json` の版は、リリースの手順（`npm version minor`）で上げる
- 作業: 2026-12-11〜12（提案 → 実測 → 人の判断 → 実装・テスト・文書）
- 人が判断した箇所: proposal.md の「判断の結果」。既定を「制限しない」から「設定を必須にする」へ変えた

## 測ったこと

- 変更の前（`PDF_WRITER_FONT` を外して実行）: `TEST_FONT_PATH` なし 573 passed・55 skipped、あり 626 passed・2 skipped
- 変更の後: なし 593 passed・55 skipped、あり 646 passed・2 skipped（増えた 20 件は `tests/allowed-dirs.test.ts`）
- 既存のテストは、`vitest.config.ts` の `setupFiles`（`tests/helpers/allowed-dirs-setup.ts`）で一時ディレクトリ・リポジトリ・テスト用フォントの場所を許可して、期待値を変えずに通る
- 実装を 1 か所ずつ逆にしたとき（3.5）:
  - ハンドラの入口の検査を外す → 12 件が落ちる
  - シンボリックリンクを解かない → 3 件が落ちる
  - 前方一致で比べる → 1 件が落ちる（隣のディレクトリ）
  - 設定が無いとき通す → 1 件が落ちる
  - `inputPaths` を見ない → 1 件が落ちる
- 4.1: `tools/list` の inputSchema のうち、名前に path / dir を含むか説明に absolute path を含む引数の集合が、検査の一覧（`PATH_ARGUMENTS`）と一致することをテストで確かめる

## 仕様と実装のずれ

- 004 を「設定しないときは制限しない」から「設定は必須」に変え、設定ファイルを足した
- 005（設定が無いことを知らせる）を足した
- 001・002 の前提を「環境変数に使える項目があるとき」から「許可するディレクトリ（004）に使える項目があるとき」に変えた

## 未了

- 4.2 報告の再現キット（`poc.py`）は手元に無く、走らせていない
- 4.6 `openspec archive` は、人が `approved`・`pr` を書いた後に行う
