## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-019 基準を超える入力は allowLargeFile で 1 回ごとに承諾して編集する

入力の PDF を開く編集のツールは、引数 `allowLargeFile`（真偽値、既定 `false`）を受け取る（SHALL）。SPEC-WRITER-COMMON-ERRORS-009（`merge_pdfs` では 010 の合計）の基準を超える入力を、`allowLargeFile: true` の呼び出しに限り、SPEC-WRITER-COMMON-ERRORS-021 の天井まで編集する（SHALL）。そのときの応答は、最上位に `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を置き、基準を超える入力を承諾のうえで編集したことを応答の文に書く（SHALL）。基準を超えずに編集したときは `largeFile` を置かない（SHALL）。承諾はその 1 回の呼び出しだけに当て、サーバーは覚えない（SHALL）。

#### Scenario: allowLargeFile を付けると基準を超える入力を編集する

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `rotate_pages` に渡す
- **THEN** 成功し、`largeFile` は `{ "sizeBytes": 入力のバイト数, "limitBytes": 1048576, "ceilingBytes": 1073741824, "consent": "argument" }`、出力は基準を上げて同じ引数で書いた出力と同じ

#### Scenario: merge_pdfs は合計に当てる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、0.6 MiB の PDF を 2 つ `allowLargeFile: true` で `merge_pdfs` に渡す
- **THEN** 成功し、`largeFile.sizeBytes` は 2 つの大きさの合計

#### Scenario: 承諾は次の呼び出しに持ち越さない

- **WHEN** `allowLargeFile: true` で編集した後に、同じ PDF を `allowLargeFile` 無しで同じツールに渡す
- **THEN** `code` は `FILE_TOO_LARGE`、出力のファイルは無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-020 allowLargeFile が無いときの FILE_TOO_LARGE は、呼び直す手を先に案内する

基準を超える入力を `allowLargeFile` 無しで渡されたときの `FILE_TOO_LARGE` は、`next_actions` を `allow_large_file`（同じツールを `allowLargeFile: true` で呼び直す手。`example.arguments` は `{ "allowLargeFile": true }`）、`raise_size_limit` の順にし、`detail` に `ceilingBytes` を足す（SHALL）。

#### Scenario: 呼び直す手を先に案内する

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile` 無しで `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`next_actions` の `action` は順に `allow_large_file`・`raise_size_limit`、`detail.ceilingBytes` は 1073741824、出力のファイルは無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-021 天井は環境変数で決め、allowLargeFile でも超えない

天井は、環境変数 `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`（単位は MiB）の値にし、設定が無いとき・正の数でない値のときは 1,024 MiB（1,073,741,824 バイト）にする（SHALL）。値が基準より小さいときは、基準を天井とする（SHALL）。天井を超える入力（`merge_pdfs` では合計）は、`allowLargeFile: true` でも、中身を読む前に `FILE_TOO_LARGE` で断り、出力を作らない（SHALL）。このときの `detail` は、009 の項目に `reason: "OVER_CEILING"`・`ceilingBytes`・`ceilingEnvVar` を足し、`next_actions` は `raise_size_ceiling`（`example.env` に、この入力が通る天井の値）だけにする（SHALL）。

#### Scenario: 天井を超える入力は allowLargeFile でも断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1`、`PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は `OVER_CEILING`、`detail.ceilingBytes` は 1048576、`detail.ceilingEnvVar` は `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`、`next_actions` は `raise_size_ceiling` の 1 つだけ、出力のファイルは無い

#### Scenario: 設定が無いときの天井は 1 GiB

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を設定しない
- **THEN** 天井は 1073741824 バイト

#### Scenario: 基準より小さい天井は基準にそろえる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `300`、`PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を `100` にする
- **THEN** 天井は 314572800 バイト
