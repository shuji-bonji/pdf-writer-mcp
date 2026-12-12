## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-006 出力先に書けないときは INVALID_ARGUMENT にし、出力のパスを名指す

出力のファイルを書けない（親のフォルダーを作れない・ファイルを書けない）ときは、`INTERNAL_ERROR` ではなく `INVALID_ARGUMENT`（`retryable: true`）を返す（SHALL）。`error` は出力のパス（0.35.0 からは、`outputFile` を出力先に照らして解決した絶対パス）を名指し、`detail` に `reason`（`PERMISSION_DENIED`・`NOT_A_DIRECTORY`・`IS_A_DIRECTORY`・`READ_ONLY_FILESYSTEM`・`NO_SPACE`・`FILESYSTEM_ERROR` のどれか）・`path`（出力のパス）・`cause`（元の例外の文）を書く（SHALL）。全書き直しで入力を組み直せなかったときは、`code` を `INVALID_PDF` のまま、`error` で入力と出力の両方のパスを名指し、`detail` に `inputPath`・`outputPath` を書く（SHALL）。入力のパスを「書けなかった」と名指さない（SHALL）。

#### Scenario: 出力のフォルダーの位置にファイルがある

- **WHEN** 出力先の中の通常のファイル `<file>` の下（`<file>/out.pdf`）を `outputFile` にして `rotate_pages` を呼ぶ
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `NOT_A_DIRECTORY`、`detail.path` は解決した出力のパス、`error` にそのパスがある

#### Scenario: 出力のフォルダーに書く権限が無い

- **WHEN** 出力先の中の、書く権限の無いフォルダーの下を `outputFile` にして `rotate_pages` を呼ぶ（root で走るときは飛ばす）
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `PERMISSION_DENIED`

#### Scenario: 入力を組み直せないときは両方のパスを名指す

- **WHEN** `/Resources` の無いページを持つ文書を、別の `outputFile` にして `set_metadata` に渡す
- **THEN** `code` は `INVALID_PDF`、`error` は `Cannot rewrite` で始まって入力と出力の両方のパスを含み、`detail.outputPath` は解決した出力のパス
