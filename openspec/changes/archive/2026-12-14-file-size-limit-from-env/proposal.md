---
approved: 2026-12-14
pr: 63
implementation: required
targets: [common-errors]
---

# Proposal

## Why

大きさの上限を超えたときの応答が、3 サーバーでそろっていません（pdf-agent-stack#67）。pdf-writer-mcp 0.35.1 は次の 3 項目だけを返します。

```json
{ "error": "\"…/over-100.pdf\" is too large (100MB, max 100MB)", "code": "FILE_TOO_LARGE", "retryable": false }
```

- 上限は定数（`src/constants.ts` の `INPUT_PDF_MAX_BYTES`、100 MiB）で、変える手段がありません。
- 大きさを MB に丸めて書くので、上限を少しだけ超えたファイルで 2 つが同じ数になります（上の文は 104,858,000 バイトのファイル。pdf-reader-mcp#86 と同じ形）。
- `src/services/edit-open.ts` は、ファイル全体を読んでから大きさを比べています。上限を超えるファイルも、断る前にメモリーに載ります。
- `merge_pdfs` は、上限を 1 ファイルごとに当てていて、合計には当てていません。

2026-12-13 に、family の規約（pdf-agent-stack の `docs/specs/06` §2.3「`FILE_TOO_LARGE` の形」「`detail` の項目名」）が決まりました。この変更は、それを writer に入れます。

## What Changes

- 環境変数 `PDF_WRITER_MAX_FILE_SIZE_MB`（MiB）を足す。設定が無いとき・正の数でない値のときは 200 MiB。
- `FILE_TOO_LARGE` の `retryable` を `true` にし、`hint`・`next_actions`（`raise_size_limit`）・`detail`（`sizeBytes`・`limitBytes`・`envVar`）を返す。`error` の文を family の形にする。
- 大きさは、中身を読む前に比べる。
- `merge_pdfs` は、入力の合計にも同じ上限を当てる。

### 変わる振る舞い

- 既定の上限（104,857,600 → 209,715,200 バイト）。100 MiB を超え 200 MiB 以下の PDF は、`FILE_TOO_LARGE` ではなく編集の結果が返る。
- `FILE_TOO_LARGE` の `retryable`（`false` → `true`）、`error` の文、`hint`・`next_actions`・`detail` が付くこと。
- `merge_pdfs` に、合計が上限を超える入力を渡すと断る（今は、1 つずつが上限の内なら通る）。既定が 200 MiB なので、今通っている「100 MiB 以下を 3 つ以上、合計 200 MiB 超」の結合は断られるようになります。
- `detail.reason` の値が 1 つ増える（`TOTAL_INPUT_SIZE`）。
- README（英・日）の環境変数の表とエラーの表。

### 変わらない振る舞い

- ほかの `code` の `retryable`。成功の応答。`tools/list`。
- 添付するファイルの上限（`attach_file` の `attachmentPath`。`ATTACHMENT_MAX_BYTES`、100 MiB）とフォントのファイル。

### 対象外

- 添付するファイルの上限を環境変数で変えられるようにすること。
- 編集のメモリーを減らすこと。

## 測ったこと（2026-12-13）

公開版 0.35.1 の `dist` の `INPUT_PDF_MAX_BYTES` だけを 4 GiB に書き替え、Linux x64・Node 22.23.5 で測りました。呼び出し 1 回ごとにサーバーを起動し直し、呼び出しの後に `VmHWM`（最大の常駐メモリー）を読んでいます。検体は、無圧縮の画像 XObject を 1 個または 2,000 個持つ 1 ページの PDF です。起動直後は約 112 MiB です。

| ツール | 99 MiB（画像 1 個 / 2,000 個） | 199 MiB（画像 1 個 / 2,000 個） |
| --- | --- | --- |
| `set_metadata`・`extract_pages`・`rotate_pages`・`ensure_tagged` | 313〜316 / 326〜330 MiB | 512〜515 / 527〜530 MiB |
| `merge_pdfs`（画像 2,000 個の検体と 1 個の検体の 2 ファイル） | 529 MiB | 925 MiB |

起動直後の値を引くと、入力の大きさ（`merge_pdfs` は合計）の約 2 倍です。pdf-reader-mcp が既定を 200 MiB に決めたときの見込み（200 MiB の文書で 500 MiB 前後）と同じ水準です。合計に上限を当てれば、`merge_pdfs` も同じ水準に収まります。

## Capabilities

- `common-errors`（ADDED: 009・010、MODIFIED: 002）

仕様 ID の 008 は、開いている pdf-writer-mcp#62（change `form-argument-errors`）が使っています。この変更は main から分けたので、`npx spec-ids next common-errors` は 008 を返しますが、番号が重ならないように 009・010 にしました。

## 人が判断すること

1. **既定を 200 MiB にすること。** 2026-12-13 に決定済み。
2. **環境変数の名前。** `PDF_WRITER_MAX_FILE_SIZE_MB`（2026-12-13 に決定済み）。
3. **`merge_pdfs` の合計に上限を当てること。** 2026-12-13 に決定済み。応答の形（`detail.reason: "TOTAL_INPUT_SIZE"`・`detail.argument: "inputPaths"`、`sizeBytes` は合計）は、この提案の案です。
4. **版。** 案は 0.36.0（既定の振る舞いと `retryable` が変わり、`merge_pdfs` が断る入力が増える）。
5. **#62 との順番。** どちらを先にマージしても、仕様 ID は重なりません。実装を 1 つの版にまとめるかどうか。

## 確かめていないこと

- 測っていない範囲: 署名のある文書（`preserveSignatures` の増分更新）、タグ付きの文書、`returnBase64`、`add_annotation`、`attach_file`、`split_pdf`、ページを多く持つ文書、Node 24。
- `merge_pdfs` 以外に、複数の PDF を入力に取るツールがあるか（`tools/list` の引数の名前では `inputPaths` は `merge_pdfs` だけ）。
- pdf-publish（Skill）の `references/error-codes.md` が、`FILE_TOO_LARGE` をどう読んでいるか。
