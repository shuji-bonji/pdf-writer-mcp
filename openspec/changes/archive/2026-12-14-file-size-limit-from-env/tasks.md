## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 3〜5

## 2. 受入テストを先に書く

- [x] 2.1 1 MiB を超える PDF、1,048,577 バイトの PDF、0.6 MiB の PDF 2 つを作る
- [x] 2.2 SPEC-WRITER-COMMON-ERRORS-009 の 5 件、010 の 3 件、002 の 1 件を書き、落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/constants.ts` の `INPUT_PDF_MAX_BYTES` を、環境変数を読む関数にする（既定 200 MiB）
- [x] 3.2 `src/services/edit-open.ts`: `stat` で大きさを比べてから読む。`FILE_TOO_LARGE` の文・`hint`・`next_actions`・`detail`
- [x] 3.3 `merge_pdfs` の合計の検査
- [x] 3.4 `src/errors.ts` の `RETRYABLE` と `ErrorDetail`（`sizeBytes`・`limitBytes`・`envVar`、`reason` の `TOTAL_INPUT_SIZE`）
- [x] 3.5 README（英・日）、CHANGELOG（`docs/DESIGN.md` の版の行は、版を上げるときに本人が直す）
- [x] 3.6 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 `tools/list` が変わらないこと（済み）。両方のモードでのテストは、`TEST_FONT_PATH` なしだけ済み。ありは未実施（作業環境にフォントが無い）
- [x] 4.2 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
- [x] 4.3 `openspec archive file-size-limit-from-env --yes`（実装の PR で）
