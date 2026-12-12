## REMOVED Requirements

### Requirement: SPEC-WRITER-ALLOWED-DIRS-001 許可したディレクトリの外のファイルを読まない

**Reason**: 1 つの許可フォルダー（`allowedDirs`）では、読むだけのつもりのフォルダーにも書けてしまうため、目的ごとの場所（locations）に置き換える（2026-12-12 の人の決定。s1000d-stack core 0.32.0 と同じ考え方）。

**Migration**: `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` に書いたフォルダーを、読む場所は `PDF_INPUT_DIRS`・`inputDirs` に、書く場所は `PDF_OUTPUT_DIR`・`outputDir` に移す。`allowedDirs` は読み替えない（SPEC-WRITER-LOCATIONS-005）。

### Requirement: SPEC-WRITER-ALLOWED-DIRS-002 許可したディレクトリの外には書かない

**Reason**: 1 つの許可フォルダー（`allowedDirs`）では、読むだけのつもりのフォルダーにも書けてしまうため、目的ごとの場所（locations）に置き換える（2026-12-12 の人の決定。s1000d-stack core 0.32.0 と同じ考え方）。

**Migration**: `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` に書いたフォルダーを、読む場所は `PDF_INPUT_DIRS`・`inputDirs` に、書く場所は `PDF_OUTPUT_DIR`・`outputDir` に移す。`allowedDirs` は読み替えない（SPEC-WRITER-LOCATIONS-005）。

### Requirement: SPEC-WRITER-ALLOWED-DIRS-003 断るときは、どの引数のどのパスかと、許可したディレクトリを返す

**Reason**: 1 つの許可フォルダー（`allowedDirs`）では、読むだけのつもりのフォルダーにも書けてしまうため、目的ごとの場所（locations）に置き換える（2026-12-12 の人の決定。s1000d-stack core 0.32.0 と同じ考え方）。

**Migration**: `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` に書いたフォルダーを、読む場所は `PDF_INPUT_DIRS`・`inputDirs` に、書く場所は `PDF_OUTPUT_DIR`・`outputDir` に移す。`allowedDirs` は読み替えない（SPEC-WRITER-LOCATIONS-005）。

### Requirement: SPEC-WRITER-ALLOWED-DIRS-004 設定は必須とし、設定が無ければパスを伴う呼び出しを断る

**Reason**: 1 つの許可フォルダー（`allowedDirs`）では、読むだけのつもりのフォルダーにも書けてしまうため、目的ごとの場所（locations）に置き換える（2026-12-12 の人の決定。s1000d-stack core 0.32.0 と同じ考え方）。

**Migration**: `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` に書いたフォルダーを、読む場所は `PDF_INPUT_DIRS`・`inputDirs` に、書く場所は `PDF_OUTPUT_DIR`・`outputDir` に移す。`allowedDirs` は読み替えない（SPEC-WRITER-LOCATIONS-005）。

### Requirement: SPEC-WRITER-ALLOWED-DIRS-005 設定が無いことを、起動時とクライアントへの説明で知らせる

**Reason**: 1 つの許可フォルダー（`allowedDirs`）では、読むだけのつもりのフォルダーにも書けてしまうため、目的ごとの場所（locations）に置き換える（2026-12-12 の人の決定。s1000d-stack core 0.32.0 と同じ考え方）。

**Migration**: `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` に書いたフォルダーを、読む場所は `PDF_INPUT_DIRS`・`inputDirs` に、書く場所は `PDF_OUTPUT_DIR`・`outputDir` に移す。`allowedDirs` は読み替えない（SPEC-WRITER-LOCATIONS-005）。

