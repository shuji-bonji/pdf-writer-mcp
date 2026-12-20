---
approved: 2026-12-20
pr: 89
implementation: required
targets: [common-errors]
---

# Proposal

## Why

pdf-agent-stack#74 の最後の段です。writer は、4 ツール（`set_metadata`・`add_annotation`・`add_bookmarks`・`attach_file`）の範囲ごとに読む増分更新を、大きさの上限から外しました（INCREMENTAL-UPDATE-005、0.41.0）。それ以外の編集は、今も入力の全体を読みます。基準（200 MiB、または `PDF_WRITER_MAX_FILE_SIZE_MB`）を超える入力を編集するには、サーバーを起動する設定を変えて起動し直すしかありません。

#74 で 2026-12-14 に決まったこと（天井は既定 1 GiB・引数は `allowLargeFile`・承諾は 1 回の呼び出しごと・応答に「確認のうえで処理した」と書く）と、2026-12-20 の本人の選択（elicitation は後回しにし、引数の方法を先に入れる）を形にします。pdf-reader-mcp・pdf-verify-mcp にも同じ形の変更を出します。

測定（#74 の 2026-12-14 のコメント）: 999 MiB の入力で、`set_metadata`（全体の書き直し）は 2.1 GiB・7 秒、`merge_pdfs`（499 MiB を 2 つ）は 2.2 GiB でした。

## What Changes

- common-errors（ADDED 019）: 編集のツールに引数 `allowLargeFile`（真偽値、既定 `false`）を足す。SPEC-WRITER-COMMON-ERRORS-009・010 で断る入力のうち天井以下のものを、`allowLargeFile: true` の呼び出しに限り編集し、応答に `largeFile` を書く。`merge_pdfs` は、入力の合計に当てる。
- common-errors（ADDED 020）: `allowLargeFile` が無いときの `FILE_TOO_LARGE` は、`next_actions` の先頭に `allow_large_file` を置き、`detail` に `ceilingBytes` を足す。
- common-errors（ADDED 021）: 天井は環境変数 `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`（MiB）。既定 1,024 MiB、基準より小さい値なら基準。天井を超える入力は `allowLargeFile` でも断る（`detail.reason: "OVER_CEILING"`）。

変えないもの: 範囲ごとに読む 4 ツールの増分更新（上限なし。回復読みと `returnBase64` のときは 2 段の上限を当てる）、生成のツール（入力の PDF が無い）、`allowLargeFile` が無いときに断るかどうか。

版の案: 0.42.0（minor。引数が増える）。

## 人が判断すること

1. **応答の項目。** verify・reader と同じく、基準を超えて編集したときだけ `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を応答の最上位に置く案です。
2. **`merge_pdfs` の合計。** 合計が天井を超えるときは `OVER_CEILING` で、`detail.reason` は `TOTAL_INPUT_SIZE` ではなく `OVER_CEILING` にし、合計であることは `error` と `detail.argument: "inputPaths"` で示す案です。
