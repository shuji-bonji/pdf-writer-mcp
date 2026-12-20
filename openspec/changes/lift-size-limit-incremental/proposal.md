---
approved: 2026-12-20
pr: 86
implementation: required
targets: [incremental-update, common-errors]
---

# Proposal

## Why

`preserveSignatures: true` で出力のパスに書く編集は、0.39.0（変更 `range-read-incremental`、SPEC-WRITER-INCREMENTAL-UPDATE-001）から入力を 65,536 バイト以下の塊で読み、入力のファイル全体をメモリーに持ちません（199 MiB の検体の `set_metadata` で、最大の常駐メモリーが 481 MiB から 99〜106 MiB）。それでも、その仕様 PR で「大きさの上限は変えない」と決めていたので、今も `openForEdit` の先頭で、200 MiB（または `PDF_WRITER_MAX_FILE_SIZE_MB`）を超える入力を `FILE_TOO_LARGE` で断ります。

pdf-agent-stack#74 は「範囲ごとの読みが入った経路では、上限そのものが要らなくなる」と整理していました。2026-12-20 に全体を読む経路を数え直し（pdf-agent-stack の設計メモ `stack-74-two-stage-limit.md`）、本人が「範囲ごとに読む経路から上限を外してから 2 段に進む」を選びました。pdf-verify-mcp の `verify_signatures` にも同じ変更を出しています（pdf-verify-mcp#75）。

## What Changes

- incremental-update（ADDED 005）: `set_metadata`・`add_annotation`・`add_bookmarks`・`attach_file` の 4 ツールで、`preserveSignatures: true` で出力のパスに書き、`returnBase64` を付けない編集は、入力を大きさの上限で断らない。ほかの 4 ツール（`stamp_page_numbers`・`add_watermark`・`ensure_tagged`・`tag_form_fields`）と `ensure_pdfa` は、今までどおり中身を読む前に上限で断る。入力の全体を読む 2 つの場合、つまり `returnBase64: true`（または出力のパスが無い）ときと、`/Prev` の鎖が切れていて回復読みをするときは、全体を読む前に上限と比べ、超えていれば 009 と同じ形の `FILE_TOO_LARGE` で断り、出力を作らない。
- common-errors（MODIFIED 009）: 上限を中身を読む前に当てる対象から、005 の編集を除く。ほかの文と Scenario は変えない。

## 出し直した理由（2026-12-20）

この変更は #85 で一度承認されました。実装の前に 9 ツールを測ったところ（下の「測った結果」）、範囲ごとの読みが効くのは画像の多い文書の `set_metadata` だけで、ほかは 199 MiB の入力で約 500 MiB を使いました。原因は normativepdf 0.13.0 の 2 か所（`allocate` の参照の走査と、ページツリーの検査の `/Contents`）が、ストリームの中身まで読むことでした。本人がカードで「normativepdf を直し、対象を 4 つに」を選び、normativepdf の変更 `scan-without-stream-data`（normativepdf#19 承認、実装 normativepdf#20）で 2 か所を直しました。その版で測り直した結果から、005 の対象を、メモリーが入力の大きさに左右されない 4 ツールに絞ります。`approved`・`pr` は空に戻しました。

前提: normativepdf の上の変更の公開（0.13.1 の案）。実装 PR で依存を上げます。

変えないもの: 全体を書き直す編集（`preserveSignatures` 無し）と `merge_pdfs`（010）の上限、`FILE_TOO_LARGE` の文・`detail`・`next_actions` の形、環境変数の名前と既定、001〜004。

版の案: 0.41.0（minor。断っていた入力が通るようになる）。

## 何が変わるか

| 入力（上限を超える署名付きの PDF） | 0.40.0 | この変更の後 |
| --- | --- | --- |
| 4 ツールで `preserveSignatures: true`・`outputFile` | `FILE_TOO_LARGE` | 編集する |
| ほかのツールで `preserveSignatures: true`・`outputFile` | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| `preserveSignatures: true`・`returnBase64: true` | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| `preserveSignatures: true`、`/Prev` の鎖が切れた文書 | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| `preserveSignatures` 無し | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |

## 測った結果（2026-12-20、Linux x64・Node 22.23.5、`preserveSignatures: true`・`outputFile`、上限 100 MiB で 1 回ずつ）

normativepdf#20 の dist を入れ、ブランチ `feat/lift-size-limit-incremental` で測った最大の常駐メモリーです。検体 A は 199 MiB（無圧縮の画像 XObject 2,000 個）、検体 B は 157 MiB（150 MiB の内容ストリームが 1 つ）で、どちらも署名付きです。

| ツール | 検体 A | 検体 B | 005 の対象 |
| --- | --- | --- | --- |
| `set_metadata` | 107 MiB | 106 MiB | ○ |
| `add_annotation` | 108 MiB | 106 MiB | ○ |
| `add_bookmarks` | 104 MiB | 103 MiB | ○ |
| `attach_file` | 101 MiB | 101 MiB | ○ |
| `stamp_page_numbers` | 104 MiB | 447 MiB | ×（内容ストリームを書き換える） |
| `add_watermark` | 102 MiB | 444 MiB | ×（同じ） |
| `ensure_tagged` | 102 MiB | 473 MiB | ×（内容ストリームを読んで包む） |
| `ensure_pdfa` | 543 MiB | 456 MiB | ×（文書全体を組み直す。001 の対象外） |
| `tag_form_fields` | 測っていない | 測っていない | ×（フォームの検体が無い） |

normativepdf 0.13.0 では、検体 A の `set_metadata` 以外はどれも約 430〜500 MiB でした。

## 確かめること（実装 PR）

- 4 ツールの 005 の Scenario を受入テストにする（`set_metadata` だけでなく 4 ツール）。
- 対象外のツールは、上限を超える入力を今までどおり断ることをテストにする。
- 実装の後に 4 ツールを検体 A・B で測り直し、record.md に書く。
