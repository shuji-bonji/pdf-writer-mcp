## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-011 /ByteRange は整数の組の配列として読めたものだけを数える

暗号化されていない文書（trailer に `/Encrypt` が無い文書）では、編集の入口は catalog の `/AcroForm` の `/Fields` から `/Kids` を辿り、`FT`（親から継承した値を含む）が `Sig` の終端のフィールドの `V` にある署名辞書を集め、その `/ByteRange` を整数の組（開始位置・長さ）の配列として読み、同じ辞書の `/SubFilter` を読む（SHALL。ISO 32000-2 §12.7.5.5）。同じ署名辞書を 2 つのフィールドが指すときは 1 つと数える（SHALL）。どのフィールドからも辿れない署名辞書と、コメントや内容ストリームの中の `/ByteRange` という文字列は数えない（SHALL）。暗号化された文書では、入力のバイト列に現れる `/ByteRange` の後ろを配列として読み、同じ辞書の `/SubFilter` を読む（SHALL。署名辞書の値は直接オブジェクトで、`/SubFilter` は名前なので、鍵を導けない文書でも読める）。このバイト列の走査は、入力を 65,536 バイト以下の塊で読みながら行う（SHALL）。整数の組の配列として読めない `/ByteRange` は数えない（SHALL）。読めた配列は `found` に数え、SPEC-WRITER-COMMON-ERRORS-012 の判定で `fits`・`doesNotFit`・`notChecked` のどれか 1 つに入れる（SHALL）。

#### Scenario: 配列として読めない /ByteRange の文字列は数えない

- **WHEN** 内容ストリームの文字列に `/ByteRange` という語だけを持ち、署名辞書を持たないファイルを数える
- **THEN** `found` は 0

#### Scenario: 署名フィールドの V にある署名辞書を数える

- **WHEN** `/AcroForm` の `/Fields` の署名フィールド（`FT` は `Sig`）の `V` に、このファイルの上で合う `/ByteRange` を持つ署名辞書がある文書を数える
- **THEN** `found` は 1、`fits` は 1

#### Scenario: 親から継承した FT も署名フィールドとして辿る

- **WHEN** `FT` が `Sig` の親フィールドの `/Kids` にある、`FT` を持たない終端のフィールドの `V` に署名辞書がある文書を数える
- **THEN** `found` は 1

#### Scenario: どのフィールドからも辿れない署名辞書は数えない

- **WHEN** 署名フィールドの `V` にある署名辞書 1 つに加えて、増分更新で足した、どのフィールドからも参照されない署名辞書（`/Type /Sig` と配列として読める `/ByteRange` を持つ）を 1 つ持つ文書を数える
- **THEN** `found` は 1（0.38.0 では 2）

#### Scenario: コメントの中の /ByteRange は数えない

- **WHEN** 署名辞書を持たず、`%%EOF` の後ろに `% /ByteRange [0 0 0 0]` というコメントの行を持つ文書を、フラグ無しで `set_metadata` に渡す
- **THEN** `SIGNED_PDF` にならずに成功する（0.38.0 では `SIGNED_PDF`）

#### Scenario: 暗号化された文書はフィールドを辿らずに数える

- **WHEN** 空の利用者パスワードで暗号化され、どのフィールドからも参照されない署名辞書を 1 つ持つ文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.byteRanges.found` は 1

## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-017 読んでいるあいだに入力が変わったら FILE_CHANGED で断る

SPEC-WRITER-INCREMENTAL-UPDATE-001 の読み方で入力を開いた編集は、開いたときの入力のファイルの大きさと更新時刻を覚え、出力に複製する前と複製した後に比べる（SHALL）。どちらかが変わっていたとき、または複製した長さが開いたときの長さと違うときは、`INVALID_ARGUMENT`（`retryable: true`）で断り、`detail` に `reason: "FILE_CHANGED"`・`path`（入力のパス）・`cause`（何が変わったか）を書き、出力を作らない（SHALL。一時ファイルは消す）。形は pdf-verify-mcp の SPEC-VERIFY-COMMON-ERRORS-007 と同じにする（SHALL）。

#### Scenario: 編集のあいだに入力が書き換えられた

- **WHEN** `preserveSignatures: true` の `set_metadata` が入力を開いた後、出力に複製する前に、入力のファイルの後ろにバイトを足す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FILE_CHANGED`、`detail.path` は入力のパスで、出力のファイルは無い

#### Scenario: 入力が変わらなければ断らない

- **WHEN** 同じ呼び出しを、入力を変えずに行う
- **THEN** 成功し、`FILE_CHANGED` にならない
