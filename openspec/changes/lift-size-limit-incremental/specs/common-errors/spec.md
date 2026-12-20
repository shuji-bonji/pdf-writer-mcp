## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-009 入力の PDF の大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く

編集のツールが開く入力の PDF の大きさの上限は、環境変数 `PDF_WRITER_MAX_FILE_SIZE_MB`（単位は MiB = 1,048,576 バイト）の値にし、設定が無いとき・正の数でない値のときは 200 MiB（209,715,200 バイト）にする（SHALL）。上限を超える PDF は、中身を読む前に `FILE_TOO_LARGE` で断り、出力のファイルを作らない（SHALL）。ただし、範囲ごとに読む 4 ツールの増分更新は SPEC-WRITER-INCREMENTAL-UPDATE-005 に従う。`error` に大きさと上限をバイト数（3 桁ごとのコンマ）で書いて MiB の概数を括弧で添え、`hint` に環境変数の名前を書き、`detail` に `sizeBytes`・`limitBytes`・`envVar` を、`next_actions` に `raise_size_limit`（`example.env` に、この入力が通る値）を書く（SHALL）。

#### Scenario: 上限を超える PDF は、大きさと上限をバイト数で書く

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`、`detail` は `{ "sizeBytes": ファイルのバイト数, "limitBytes": 1048576, "envVar": "PDF_WRITER_MAX_FILE_SIZE_MB" }`、`error` は `1,048,576 bytes (1 MiB)` とファイルのバイト数をコンマで区切った数を含み、`hint` は `PDF_WRITER_MAX_FILE_SIZE_MB` を含み、出力のファイルは無い

#### Scenario: 上限を 1 バイトだけ超える PDF でも、文の中の大きさと上限は別の数になる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1,048,577 バイトの PDF を `set_metadata` に渡す
- **THEN** `error` は `1,048,577 bytes` と `1,048,576 bytes` の両方を含み、`next_actions` の `raise_size_limit` の `example.env` は `{ "PDF_WRITER_MAX_FILE_SIZE_MB": "2" }`

#### Scenario: 案内された値にすると同じ PDF を編集できる

- **WHEN** 上のエラーの `example.env` の値を `PDF_WRITER_MAX_FILE_SIZE_MB` に設定して、同じ PDF を `set_metadata` に渡す
- **THEN** エラーにならず、出力のファイルができる

#### Scenario: 設定が無いときの上限は 200 MiB

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を設定しない
- **THEN** 上限は 209715200 バイト

#### Scenario: 正の数でない値は既定として扱う

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `abc`・`0`・`-5`・空文字列のそれぞれにする
- **THEN** 上限は 209715200 バイト
