## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-005 暗号化文書の拒否は、鍵を導けたかを分けて返す

`ENCRYPTED_PDF` の本文の `detail.keyDerived` に、空の利用者パスワードで鍵を導けたか（ISO 32000-2 §7.6.4.3.2）を真偽値で書く（SHALL）。`hint` は 2 つで分け、導けた文書には writer の外で復号すれば編集できることと、読むだけなら pdf-reader-mcp・pdf-verify-mcp がそのまま読めることを、導けない文書には利用者パスワードで復号してから渡すことを書く（SHALL）。ただし、SPEC-WRITER-COMMON-ERRORS-018 の `found` が 1 以上の文書（署名辞書を持つ暗号化文書）では、`detail.byteRanges` に 018 の 4 つの数を書き、`hint` に復号のコマンドの例を書かない（SHALL）。その `hint` には、署名辞書があること、pdf-writer-mcp は書き戻すときに暗号化し直さないので `/ByteRange` が指す範囲を残したまま編集する道が無いこと、writer の外で復号するとファイル全体が書き直されて `/ByteRange` が指すバイトが残らないこと（§12.8.1）、読むだけなら pdf-reader-mcp・pdf-verify-mcp がそのまま読めることを書く（SHALL）。

#### Scenario: 鍵を導ける暗号化文書

- **WHEN** 空の利用者パスワードで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `true`、`hint` に `pdf-reader-mcp` がある

#### Scenario: 鍵を導けない暗号化文書

- **WHEN** 利用者パスワード付きで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `false`、`hint` に `password` がある

#### Scenario: 署名辞書を持つ暗号化文書は、復号の例を出さずに署名辞書があることを書く

- **WHEN** 空の利用者パスワードで暗号化され、配列として読める `/ByteRange` を 1 つ持つ文書（`enc-signed-modify-allowed.pdf`）を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `true`、`detail.byteRanges.found` は 1 で、`hint` に `/ByteRange` と `pdf-reader-mcp` があり、`qpdf` と `--decrypt` が無い。`next_actions` に `retry_with_preserveSignatures` が無い

## REMOVED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-011 /ByteRange は整数の組の配列として読めたものだけを数える

**Reason**: 署名辞書を `/AcroForm` の `/Fields` から辿る規則は、pdf-verify-mcp の `verify_signatures` が報告する署名（`/AcroForm` の無い文書のページ上の署名フィールド、どのフィールドからも指されない署名辞書）を数えなかった。数えなかった署名は、フラグ無しの編集で全体を書き直して壊す。
**Migration**: SPEC-WRITER-COMMON-ERRORS-018（相互参照の間接オブジェクトから数える）に置き換える。011 を名指していた 005 は 018 を名指す。テストの仕様 ID は実装 PR で 018 に書き換える。

## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-018 署名辞書は相互参照の間接オブジェクトから、verify と同じ規則で数える

暗号化されていない文書（trailer に `/Encrypt` が無い）では、相互参照（鎖が切れた文書では回復したもの）に載る間接オブジェクトのうち、`/ByteRange` と `/Contents` を両方持つ辞書を署名辞書とする（SHALL。pdf-verify-mcp 0.41.0 の `verify_signatures` と同じ規則）。ファイルの中のオブジェクトは先頭の辞書だけを読み、ストリームの中身を読まない（SHALL）。暗号化された文書では、入力を 65,536 バイト以下の塊で読みながら、バイト列に現れる `/ByteRange` を探す（SHALL）。どちらも `/ByteRange` を整数の組（開始位置・長さ）の配列として、同じ辞書の `/SubFilter` を名前として読み、配列として読めないものは数えない（SHALL）。読めた配列は `found` に数え、012 の判定で `fits`・`doesNotFit`・`notChecked` のどれか 1 つに入れる（SHALL）。

#### Scenario: 配列として読めない /ByteRange の文字列は数えない

- **WHEN** 内容ストリームの文字列に `/ByteRange` という語だけを持ち、署名辞書を持たないファイルを数える
- **THEN** `found` は 0

#### Scenario: 署名フィールドの V にある署名辞書を数える

- **WHEN** `/AcroForm` の `/Fields` の署名フィールド（`FT` は `Sig`）の `V` に、このファイルの上で合う `/ByteRange` を持つ署名辞書がある文書を数える
- **THEN** `found` は 1、`fits` は 1

#### Scenario: 親から継承した FT も署名フィールドとして辿る

- **WHEN** `FT` が `Sig` の親フィールドの `/Kids` にある、`FT` を持たない終端のフィールドの `V` に署名辞書がある文書を数える
- **THEN** `found` は 1

#### Scenario: どのフィールドからも辿れない署名辞書も数える

- **WHEN** 署名フィールドの `V` にある署名辞書 1 つに加えて、増分更新で足した、どのフィールドからも参照されない署名辞書（`/Type /Sig` と配列として読める `/ByteRange` と `/Contents` を持つ）を 1 つ持つ文書を数える
- **THEN** `found` は 2（0.39.0 では 1、0.38.0 では 2）

#### Scenario: /AcroForm の無い文書のページ上の署名フィールドを数える

- **WHEN** catalog に `/AcroForm` が無く、ページの `/Annots` にある署名フィールド（`FT` は `Sig`）の `V` に署名辞書がある文書を数える
- **THEN** `found` は 1（0.39.0 では 0）

#### Scenario: コメントの中の /ByteRange は数えない

- **WHEN** 署名辞書を持たず、`%%EOF` の後ろに `% /ByteRange [0 0 0 0]` というコメントの行を持つ文書を、フラグ無しで `set_metadata` に渡す
- **THEN** `SIGNED_PDF` にならずに成功する（0.38.0 では `SIGNED_PDF`）

#### Scenario: 鎖が切れた文書では、前の版の署名辞書も数える

- **WHEN** 2 つの版で署名フィールドと署名辞書を 1 つずつ足し、最後の trailer の `/Prev` を 0 にした文書を `preserveSignatures: true` で開く
- **THEN** `found` は 2

#### Scenario: 暗号化された文書はフィールドを辿らずに数える

- **WHEN** 空の利用者パスワードで暗号化され、どのフィールドからも参照されない署名辞書を 1 つ持つ文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.byteRanges.found` は 1
