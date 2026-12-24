## ADDED Requirements

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-006 暗号化文書への preserveSignatures の編集は、足すオブジェクトを暗号化して増分で書く

`Filter` が `Standard`、`V` 5、`R` 6、`StmF` と `StrF` が `AESV3` で、空の利用者パスワードで鍵を導け、`Perms` と `P` が合い、`/Prev` の鎖が切れていない文書は、署名辞書の有無にかかわらず、`preserveSignatures: true` の編集を増分更新で書く（SHALL）。対象は `set_metadata`・`add_bookmarks`・`add_annotation`・`attach_file`・`tag_form_fields`・`ensure_tagged`・`stamp_page_numbers`・`add_watermark` とする（SHALL）。足す文字列とストリームは、元の文書の鍵で暗号化する（SHALL。ISO 32000-2 §7.6.2）。出力の先頭は入力と同じバイト列で、増分の trailer の `Encrypt` と `ID` の 1 番目の要素は入力と同じにする（SHALL。§7.5.6・§14.4）。

#### Scenario: 足した文字列は平文で現れず、開き直すと読める

- **WHEN** `P` -4 で暗号化された文書を、`preserveSignatures: true` と `title` に `writer95-title` を付けて `set_metadata` に渡す
- **THEN** 成功し、出力の先頭の入力の長さ分は入力と同じで、その後ろに `writer95-title` のバイト列は無く、出力を空のパスワードで開き直すと `/Info` の `/Title` は `writer95-title` と読める

#### Scenario: 相互参照ストリームの文書には、相互参照ストリームで足す

- **WHEN** 相互参照ストリームを持つ、`P` -4 で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** 成功し、出力の最も新しい相互参照の節は相互参照ストリームで、trailer の `ID` の 1 番目の要素は入力と同じである

#### Scenario: 署名辞書を持つ暗号化文書の配列の配置は変わらない

- **WHEN** `P` -4 で暗号化され、ファイルの上の位置に合う `/ByteRange` を 1 つ持つ文書を、`preserveSignatures: true` を付けて `add_bookmarks` に渡す
- **THEN** 成功し、`/ByteRange` が指す範囲のバイト列は入力と同じである

#### Scenario: ensure_pdfa は暗号化文書を断る

- **WHEN** 同じ文書を、`preserveSignatures: true` を付けて `ensure_pdfa` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、出力のファイルは無い

### Requirement: SPEC-WRITER-INCREMENTAL-UPDATE-007 暗号化した増分の IV は実行ごとの乱数にする

暗号化した増分更新の初期化ベクトル（ISO 32000-2 §7.6.3.3）は、実行のたびに `globalThis.crypto.getRandomValues` から取る（SHALL）。`SOURCE_DATE_EPOCH` を設定しても、暗号化した増分のバイト列は実行ごとに変わってよく、再現を保証しない（SHALL）。暗号化されていない文書の増分更新のバイト列は、今までどおり変えない（SHALL）。

#### Scenario: 同じ引数で 2 回書くと、足した部分のバイト列が違う

- **WHEN** `SOURCE_DATE_EPOCH` を設定し、`P` -4 で暗号化された文書を、同じ引数の `set_metadata`（`preserveSignatures: true`）に 2 回渡す
- **THEN** 2 つの出力は、先頭の入力の長さ分が同じで、その後ろが違い、どちらも開き直すと同じ `/Title` を読める

#### Scenario: 暗号化されていない文書の増分は再現する

- **WHEN** `SOURCE_DATE_EPOCH` を設定し、暗号化されていない署名付きの文書を、同じ引数の `set_metadata`（`preserveSignatures: true`）に 2 回渡す
- **THEN** 2 つの出力はバイトごとに同じである
