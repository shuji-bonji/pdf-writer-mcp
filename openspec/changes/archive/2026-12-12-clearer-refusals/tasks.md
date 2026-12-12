# Tasks

## 0. 前提

- [x] 0.1 人の依頼（2026-12-12、公開版の動作確認で見つけた軽微な点 1・2 を直す）。ブランチは `fix/clearer-refusals`。`src/services/locations.ts` の変更は pdf-reader-mcp・pdf-verify-mcp と同じ

## 1. 受入テスト

- [x] 1.1 `tests/locations.test.ts` に 002 の Scenario 2 件と 006 の Scenario 3 件を足す（006 は MCP の `tools/call` 越し）
- [x] 1.2 `src/` を変える前の状態で、足したテストのうち 4 件が落ちることを確かめる（「ほかの宣言に無いキー」は変える前も通る）

## 2. 実装

- [x] 2.1 `src/services/locations.ts` の `resolveReadPath`: 相対パスがリンクで外に出た場所があり、どこにも一致しなければ `OUTSIDE_LOCATIONS` で断る
- [x] 2.2 `src/tools/public-args.ts` の `toPublicSchema`: 宣言に無いキーの誤り文を `unrecognizedKeysMessage` で作る（`tools/list` の JSON Schema は変わらない）
- [x] 2.3 書き出しに失敗したときの hint（`errors.ts` の `outputWriteError`）が、外した `outputPath` を名指していたので `outputFile`・`outputFolder` に直す（仕様の文は hint を定めていないので変えない）
- [x] 2.4 CHANGELOG

## 3. 確認

- [x] 3.1 test（`TEST_FONT_PATH` なし）、typecheck、check、build、`openspec validate --all` が終了コード 0
- [x] 3.2 proposal.md に `approved` と `pr` を書き、`openspec archive clearer-refusals --yes` を行う（人）
- [ ] 3.3 `npm version patch`（0.35.1）、署名、push、タグ、公開（人）
