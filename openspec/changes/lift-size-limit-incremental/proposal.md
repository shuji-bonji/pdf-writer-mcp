---
approved: 2026-12-20
pr: 85
implementation: required
targets: [incremental-update, common-errors]
---

# Proposal

## Why

`preserveSignatures: true` で出力のパスに書く編集は、0.39.0（変更 `range-read-incremental`、SPEC-WRITER-INCREMENTAL-UPDATE-001）から入力を 65,536 バイト以下の塊で読み、入力のファイル全体をメモリーに持ちません（199 MiB の検体の `set_metadata` で、最大の常駐メモリーが 481 MiB から 99〜106 MiB）。それでも、その仕様 PR で「大きさの上限は変えない」と決めていたので、今も `openForEdit` の先頭で、200 MiB（または `PDF_WRITER_MAX_FILE_SIZE_MB`）を超える入力を `FILE_TOO_LARGE` で断ります。

pdf-agent-stack#74 は「範囲ごとの読みが入った経路では、上限そのものが要らなくなる」と整理していました。2026-12-20 に全体を読む経路を数え直し（pdf-agent-stack の設計メモ `stack-74-two-stage-limit.md`）、本人が「範囲ごとに読む経路から上限を外してから 2 段に進む」を選びました。pdf-verify-mcp の `verify_signatures` にも同じ変更を出しています（pdf-verify-mcp#75）。

## What Changes

- incremental-update（ADDED 005）: `preserveSignatures: true` で出力のパスに書き、`returnBase64` を付けない編集は、入力を大きさの上限で断らない。入力の全体を読む 2 つの場合、つまり `returnBase64: true`（または出力のパスが無い）ときと、`/Prev` の鎖が切れていて回復読みをするときは、全体を読む前に上限と比べ、超えていれば 009 と同じ形の `FILE_TOO_LARGE` で断り、出力を作らない。
- common-errors（MODIFIED 009）: 上限を中身を読む前に当てる対象から、005 の編集を除く。ほかの文と Scenario は変えない。

変えないもの: 全体を書き直す編集（`preserveSignatures` 無し）と `merge_pdfs`（010）の上限、`FILE_TOO_LARGE` の文・`detail`・`next_actions` の形、環境変数の名前と既定、001〜004。

版の案: 0.41.0（minor。断っていた入力が通るようになる）。

## 何が変わるか

| 入力（上限を超える署名付きの PDF） | 0.40.0 | この変更の後 |
| --- | --- | --- |
| `preserveSignatures: true`・`outputFile` で編集 | `FILE_TOO_LARGE` | 編集する |
| `preserveSignatures: true`・`returnBase64: true` | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| `preserveSignatures: true`、`/Prev` の鎖が切れた文書 | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| `preserveSignatures` 無し | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |

## 確かめること（実装 PR）

001 の対象の 8 ツール（`set_metadata`・`add_annotation`・`add_bookmarks`・`attach_file`・`stamp_page_numbers`・`add_watermark`・`ensure_tagged`・`tag_form_fields`）のうち、メモリーを測ったのは `set_metadata` だけです。`ensure_tagged`・`stamp_page_numbers`・`add_watermark` はページの内容ストリームを読むので、内容ストリームの大きさに応じてメモリーを使います。実装 PR で、画像の多い大きな検体と、内容ストリームの大きな検体で 8 ツールを測り、結果を record.md に書きます。内容ストリームの読みがファイルの大きさに近いメモリーを使うツールがあれば、そのツールを 005 の対象から外す仕様の変更を、実装の前に出し直します。
