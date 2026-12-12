# Record

- 版: 0.35.0（案）。`package.json` の版は、リリースの手順（`npm version minor`）で上げる
- 作業: 2026-12-12（人の決定 → 実装・テスト・文書。Claude、claude.ai、モデル claude-opus-5-5）
- 人が判断した箇所: proposal.md の冒頭（第 2 版の 1〜4 をすべて案のとおり。0.34.0 は公開後に deprecate）

## 測ったこと

- 変更の後: `TEST_FONT_PATH` なし 599 passed・57 skipped、あり 649 passed・7 skipped
- `tests/locations.test.ts` 28 件（消した `tests/allowed-dirs.test.ts` は 21 件）
- MCP 越しに呼ぶ既存の 4 ファイル（common-errors・edit-refusals・ensure-tagged-version・ensure-reports）は、`asPublic` で `outputPath` を `outputFile`（一時ディレクトリからの相対パス、`overwrite: true`）に直して、期待値を変えずに通る。サービスとハンドラを直接呼ぶテストは変えていない
- 実装を 1 か所ずつ逆にしたとき:
  - 絶対パスの場所の判定を外す → 4 件が落ちる
  - 既存のファイルの確認を外す → 2 件が落ちる
  - `outputFolder` を出力先の外に解決する → 1 件が落ちる
- `tools/list` の inputSchema のうち、名前に path・dir・file・folder を含む引数の集合が、`PUBLIC_PATH_ARGUMENTS` と一致することをテストで確かめる

## 仕様と実装のずれ

- 0 件

## 気づいたこと

- 0.34.0 の `split_pdf` は `outputDir` を確かめていたが、`prefix` をそのまま結合していたので、`prefix: "../x"` で許可フォルダーの外に書けた。内部のスキーマで区切りを断るようにした（CHANGELOG の Security）
- `openspec archive` は、要求が 0 件になる capability（allowed-dirs）を消せない。手順は tasks.md の 3.2
