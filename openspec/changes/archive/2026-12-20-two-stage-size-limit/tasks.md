## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 `tests/file-size-limit.test.ts` に 019・020・021 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く
- [x] 2.2 009・010 の、`next_actions` と `detail` を完全一致で比べるテストを、020 の順と `detail.ceilingBytes` に合わせて直す

## 3. 実装

- [x] 3.1 `src/constants.ts` に天井（`PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`、既定 1,024 MiB、基準未満なら基準）
- [x] 3.2 `src/services/large-file.ts`（呼び出しごとの承諾と、承諾のうえで編集した大きさ）と、`src/services/edit-open.ts` の `checkInputSize`・`overCeilingError`。大きさを比べる 4 か所（開く前・読んだ後・回復読みの前・`merge_pdfs` の合計）を `checkInputSize` に替える
- [x] 3.3 `src/errors.ts` に `allow_large_file`・`raise_size_ceiling`・`OVER_CEILING`・`ceilingBytes`・`ceilingEnvVar`
- [x] 3.4 `commonEditShape`（と `split_pdf`）に `allowLargeFile`
- [x] 3.5 `src/server.ts` で呼び出しを承諾の入れ物で包み、基準を超えて編集した応答に `largeFile` と `warnings` の 1 文を足す
- [x] 3.6 README（英・日）、CHANGELOG の `## [Unreleased]`
- [x] 3.7 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npm test`（フォント無し・`TEST_FONT_PATH` 付きの両方）、`npm run typecheck`、`npm run check`
- [x] 4.2 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.3 `openspec archive two-stage-size-limit --yes`
