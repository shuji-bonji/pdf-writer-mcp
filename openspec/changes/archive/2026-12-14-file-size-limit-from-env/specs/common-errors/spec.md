## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-009 入力の PDF の大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く

編集のツールが開く入力の PDF の大きさの上限は、環境変数 `PDF_WRITER_MAX_FILE_SIZE_MB`（単位は MiB = 1,048,576 バイト）の値にし、設定が無いとき・正の数でない値のときは 200 MiB（209,715,200 バイト）にする（SHALL）。上限を超える PDF は、中身を読む前に `FILE_TOO_LARGE` で断り、出力のファイルを作らない（SHALL）。`error` に大きさと上限をバイト数（3 桁ごとのコンマ）で書いて MiB の概数を括弧で添え、`hint` に環境変数の名前を書き、`detail` に `sizeBytes`・`limitBytes`・`envVar` を、`next_actions` に `raise_size_limit`（`example.env` に、この入力が通る値）を書く（SHALL）。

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

### Requirement: SPEC-WRITER-COMMON-ERRORS-010 merge_pdfs は入力の大きさの合計にも上限を当てる

`merge_pdfs` は、`inputPaths` のファイルの大きさの合計にも SPEC-WRITER-COMMON-ERRORS-009 の上限を当て、合計が上限を超えるときは、どのファイルの中身も読む前に `FILE_TOO_LARGE` で断る（SHALL）。このときの `detail` は、`sizeBytes` に合計を書き、`reason` に `TOTAL_INPUT_SIZE` を、`argument` に `inputPaths` を足す（SHALL）。1 つのファイルが単独で上限を超えるときは、009 の応答（`reason` なし）にする（SHALL）。使うメモリーが入力の合計とともに増えるためである（199 MiB の PDF を 2 つ渡して約 925 MiB）。

#### Scenario: 1 つずつは上限の内でも、合計が超えれば断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、0.6 MiB の PDF を 2 つ `merge_pdfs` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は `TOTAL_INPUT_SIZE`、`detail.argument` は `inputPaths`、`detail.sizeBytes` は 2 つの大きさの合計、`detail.limitBytes` は 1048576、`error` は合計であることを書き、出力のファイルは無い

#### Scenario: 合計が上限の内なら結合できる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `2` にして、同じ 2 つの PDF を `merge_pdfs` に渡す
- **THEN** エラーにならず、出力のファイルができる

#### Scenario: 1 つが単独で上限を超えるときは、そのファイルについて断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF と小さい PDF を `merge_pdfs` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は無く、`detail.sizeBytes` は上限を超えたファイルの大きさ

## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-002 retryable は code ごとに 1 つの値にする

`retryable` は、引数・フラグ・環境を変えれば同じ文書についての同じ処理が成功しうるかを表し、`code` ごとに 1 つの値に決める（SHALL）。`INVALID_ARGUMENT`・`FONT_REQUIRED`・`FONT_NOT_FOUND`・`MISSING_GLYPH`・`SIGNED_PDF`・`TAGGED_PDF`・`FILE_TOO_LARGE` は `true`、`DOC_NOT_FOUND`・`INVALID_PDF`・`ENCRYPTED_PDF`・`UNSUPPORTED_PDF_FEATURE`・`INTERNAL_ERROR` は `false` にする（SHALL）。

#### Scenario: 存在しないパスは再試行できない

- **WHEN** `rotate_pages` に存在しない絶対パスを渡す
- **THEN** `retryable` は `false`

#### Scenario: 文書の所見は再試行できない

- **WHEN** `rotate_pages` に 0 バイトのファイルを渡す
- **THEN** `code` は `INVALID_PDF`、`retryable` は `false`

#### Scenario: フラグで解けるガードは再試行できる

- **WHEN** 日本語の本文を、フォントを渡さずに `create_text_pdf` に渡す
- **THEN** `code` は `FONT_REQUIRED`、`retryable` は `true`

#### Scenario: すべての code に値が決まっている

- **WHEN** サーバーが返しうる `code` を 1 つずつ確かめる
- **THEN** どの `code` にも `retryable` の値が 1 つ決まっている

#### Scenario: 大きさの上限は環境変数で変えられるので再試行できる

- **WHEN** 大きさの上限を超える PDF を `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`
