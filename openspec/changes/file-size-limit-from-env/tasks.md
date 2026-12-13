## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 3〜5

## 2. 受入テストを先に書く

- [ ] 2.1 1 MiB を超える PDF、1,048,577 バイトの PDF、0.6 MiB の PDF 2 つを作る
- [ ] 2.2 SPEC-WRITER-COMMON-ERRORS-009 の 5 件、010 の 3 件、002 の 1 件を書き、落ちることを確かめる

## 3. 実装

- [ ] 3.1 `src/constants.ts` の `INPUT_PDF_MAX_BYTES` を、環境変数を読む関数にする（既定 200 MiB）
- [ ] 3.2 `src/services/edit-open.ts`: `stat` で大きさを比べてから読む。`FILE_TOO_LARGE` の文・`hint`・`next_actions`・`detail`
- [ ] 3.3 `merge_pdfs` の合計の検査
- [ ] 3.4 `src/errors.ts` の `RETRYABLE` と `ErrorDetail`（`sizeBytes`・`limitBytes`・`envVar`、`reason` の `TOTAL_INPUT_SIZE`）
- [ ] 3.5 README（英・日）、CHANGELOG、`docs/DESIGN.md` の版の行
- [ ] 3.6 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 `tools/list` が変わらないこと。両方のモード（`TEST_FONT_PATH` あり・なし）でテスト
- [ ] 4.2 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
- [ ] 4.3 `openspec archive file-size-limit-from-env --yes`（実装の PR で）
