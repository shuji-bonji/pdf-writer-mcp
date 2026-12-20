## ADDED Requirements

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-005 範囲ごとに読む増分更新は、大きさの上限で断らない

`preserveSignatures: true` で出力のパスに書き、`returnBase64` を付けない編集は、入力を SPEC-WRITER-COMMON-ERRORS-009 の大きさの上限で断らない（SHALL）。`returnBase64: true` のとき（出力のパスが無いときを含む）は、中身を読む前に、`/Prev` の鎖が切れた文書で回復読みをするときは、入力の全体を読む前に、入力の大きさを上限と比べ、超えていれば 009 と同じ `error`・`hint`・`detail`・`next_actions` の `FILE_TOO_LARGE` で断り、出力のファイルを作らない（SHALL）。

#### Scenario: 上限を超える署名付きの PDF に増分更新を足す

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える署名付きの PDF を、`preserveSignatures: true` と `outputFile` 付きで `set_metadata` に渡す
- **THEN** 成功し、出力のバイト列は、上限を上げて同じ引数で書いた出力と同じ

#### Scenario: base64 で返すときは上限で断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、同じ PDF を、`preserveSignatures: true`・`returnBase64: true` で `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

#### Scenario: 鎖が切れた文書は回復読みの前に上限で断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超え、最後の trailer の `/Prev` が 0 の署名付きの PDF を、`preserveSignatures: true` と `outputFile` 付きで `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、出力のファイルは無い
