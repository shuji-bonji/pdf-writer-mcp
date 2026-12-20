---
spec_id: WRITER
kind: common
introduced_by: range-read-incremental
---
# incremental-update Specification

## Purpose
`preserveSignatures: true` の編集（増分更新。ISO 32000-2 §7.5.6）が、入力をどう読み、出力をどう書くかの規則。入力の全体をメモリーに持たずに、入力の複製の後ろに追記分を足す（pdf-agent-stack#74）。

## Requirements

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-001 preserveSignatures の編集は入力の全体を 1 つのバイト列として持たない

`preserveSignatures: true` で出力のパスに書く編集は、入力のファイルを normativepdf の `ByteSource`（`length` と `read(start, end)`）として開き、1 回の読みを 65,536 バイト以下にする（SHALL）。入力のファイル全体を 1 つのバイト列として読まない（SHALL）。出力は、入力のファイルを複製し、その後ろに normativepdf の `appendUpdateSection` が返す追記分を足して作る（SHALL）。出力の先頭の、入力の長さ分のバイトは入力と同じで（ISO 32000-2 §7.5.6）、出力の全体は 0.38.0 が同じ入力・同じ引数で書いたバイト列と同じにする（SHALL）。

#### Scenario: 大きな入力の全体を読まない

- **WHEN** どこからも参照されない 8 MiB のストリームを持つ署名付きの文書を、`preserveSignatures: true` と `outputFile` 付きで `set_metadata` に渡す
- **THEN** 成功し、入力への 1 回の読みはどれも 65,536 バイト以下で、読んだバイト数の合計は入力の長さの半分より少ない

#### Scenario: 出力は 0.38.0 と同じバイト列

- **WHEN** 署名付きの文書（古典の相互参照表と、相互参照ストリームの 2 つ）を、`preserveSignatures: true` と `outputFile` 付きで `set_metadata`・`add_annotation`・`add_bookmarks` に渡す
- **THEN** 出力のバイト列は、入力のバイト列に normativepdf の `appendUpdate` を当てた結果（0.38.0 の書き方）と同じで、先頭の入力の長さ分は入力と同じ

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-002 増分更新の出力は一時ファイルに書いてから置く

001 の出力は、出力のパスと同じフォルダーの一時ファイルに書き、書き終えてから出力のパスに置き換える（SHALL）。書く途中で失敗したときは一時ファイルを消し、出力のパスにあったファイルを変えない（SHALL）。`overwrite: true` で入力と同じパスを出力に指したときも、同じ手順で書く（SHALL）。

#### Scenario: 入力と同じパスに書ける

- **WHEN** 出力先の中の署名付きの文書を、`preserveSignatures: true`・`overwrite: true` と、同じパスの `outputFile` で `set_metadata` に渡す
- **THEN** 成功し、そのパスのファイルの先頭の元の長さ分は元のファイルと同じで、後ろに増分更新の節がある

#### Scenario: 失敗したときは出力のパスのファイルが元のまま

- **WHEN** 追記分を作る途中で失敗する文書を、既にある出力のパスに `overwrite: true` で書く
- **THEN** エラーになり、出力のパスのファイルは呼ぶ前と同じバイト列で、同じフォルダーに一時ファイルが残らない

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-003 /ID の第 2 要素のダイジェストは塊ごとに計算する

増分更新で `/ID` の第 2 要素を更新するとき（ISO 32000-2 §14.4）、元のバイト列のダイジェストは、入力を 65,536 バイト以下の塊で読みながら計算する（SHALL）。値は 0.38.0 と同じ（元のバイト列と、この更新が書くオブジェクトの MD5）にする（SHALL）。

#### Scenario: /ID の第 2 要素は 0.38.0 と同じ

- **WHEN** `/ID` を持つ署名付きの文書を `preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 出力の最後の trailer の `/ID` の第 1 要素は入力と同じで、第 2 要素は 0.38.0 の書き方で計算した値と同じ

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-004 base64 で返すときは出力の全体を持つ

`returnBase64: true` のとき、または出力のパスが無いときは、出力の全体を 1 つのバイト列として作り、base64 にして返す（SHALL）。このとき入力の全体もメモリーに載る（SHALL。応答に載せる以上、避けられない）。出力のパスにも書くときは、ファイルの中身を base64 と同じバイト列にする（SHALL）。

#### Scenario: base64 とファイルが同じ

- **WHEN** 署名付きの文書を、`preserveSignatures: true`・`returnBase64: true` と `outputFile` 付きで `set_metadata` に渡す
- **THEN** 応答の base64 を戻したバイト列と、出力のファイルのバイト列が同じ

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-005 範囲ごとに読む 4 ツールの増分更新は、大きさの上限で断らない

`set_metadata`・`add_annotation`・`add_bookmarks`・`attach_file` で、`preserveSignatures: true` で出力のパスに書き、`returnBase64` を付けない編集は、入力を SPEC-WRITER-COMMON-ERRORS-009 の大きさの上限で断らない（SHALL）。ほかのツールは 009 のとおり中身を読む前に断る（SHALL）。`returnBase64: true` のとき（出力のパスが無いときを含む）は、中身を読む前に、`/Prev` の鎖が切れた文書で回復読みをするときは、入力の全体を読む前に、入力の大きさを上限と比べ、超えていれば 009 と同じ `error`・`hint`・`detail`・`next_actions` の `FILE_TOO_LARGE` で断り、出力のファイルを作らない（SHALL）。

#### Scenario: 上限を超える署名付きの PDF に増分更新を足す

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える署名付きの PDF を、`preserveSignatures: true` と `outputFile` 付きで 4 ツールのそれぞれに渡す
- **THEN** どれも成功し、出力のバイト列は、上限を上げて同じ引数で書いた出力と同じ

#### Scenario: 対象外のツールは上限で断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、同じ PDF を、`preserveSignatures: true` と `outputFile` 付きで `stamp_page_numbers` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、出力のファイルは無い

#### Scenario: base64 で返すときは上限で断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、同じ PDF を、`preserveSignatures: true`・`returnBase64: true` で `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

#### Scenario: 鎖が切れた文書は回復読みの前に上限で断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超え、最後の trailer の `/Prev` が 0 の署名付きの PDF を、`preserveSignatures: true` と `outputFile` 付きで `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、出力のファイルは無い
