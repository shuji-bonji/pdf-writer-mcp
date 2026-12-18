## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-005 暗号化文書の拒否は、鍵を導けたかを分けて返す

`ENCRYPTED_PDF` の本文の `detail.keyDerived` に、空の利用者パスワードで鍵を導けたか（ISO 32000-2 §7.6.4.3.2）を真偽値で書く（SHALL）。`hint` は 2 つで分け、導けた文書には writer の外で復号すれば編集できることと、読むだけなら pdf-reader-mcp・pdf-verify-mcp がそのまま読めることを、導けない文書には利用者パスワードで復号してから渡すことを書く（SHALL）。ただし、SPEC-WRITER-COMMON-ERRORS-011 の `found` が 1 以上の文書（署名辞書を持つ暗号化文書）では、`detail.byteRanges` に 011 の 4 つの数を書き、`hint` に復号のコマンドの例を書かない（SHALL）。その `hint` には、署名辞書があること、pdf-writer-mcp は書き戻すときに暗号化し直さないので `/ByteRange` が指す範囲を残したまま編集する道が無いこと、writer の外で復号するとファイル全体が書き直されて `/ByteRange` が指すバイトが残らないこと（§12.8.1）、読むだけなら pdf-reader-mcp・pdf-verify-mcp がそのまま読めることを書く（SHALL）。

#### Scenario: 鍵を導ける暗号化文書

- **WHEN** 空の利用者パスワードで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `true`、`hint` に `pdf-reader-mcp` がある

#### Scenario: 鍵を導けない暗号化文書

- **WHEN** 利用者パスワード付きで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `false`、`hint` に `password` がある

#### Scenario: 署名辞書を持つ暗号化文書は、復号の例を出さずに署名辞書があることを書く

- **WHEN** 空の利用者パスワードで暗号化され、配列として読める `/ByteRange` を 1 つ持つ文書（`enc-signed-modify-allowed.pdf`）を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `true`、`detail.byteRanges.found` は 1 で、`hint` に `/ByteRange` と `pdf-reader-mcp` があり、`qpdf` と `--decrypt` が無い。`next_actions` に `retry_with_preserveSignatures` が無い

## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-011 /ByteRange は整数の組の配列として読めたものだけを数える

編集の入口は、入力のバイト列に現れる `/ByteRange` の後ろを整数の組（開始位置・長さ）の配列として読み、同じ辞書の `/SubFilter` を読む（SHALL）。署名辞書の値は直接オブジェクトで（§12.8.1）、`/SubFilter` は名前なので、暗号化された文書でもバイト列の走査で読む（SHALL）。整数の組の配列として読めない `/ByteRange`（コメントや内容ストリームの中の同じ文字列など）は数えない（SHALL）。読めた配列は `found` に数え、SPEC-WRITER-COMMON-ERRORS-012 の判定で `fits`・`doesNotFit`・`notChecked` のどれか 1 つに入れる（SHALL）。

#### Scenario: 配列として読めない /ByteRange の文字列は数えない

- **WHEN** 内容ストリームの文字列に `/ByteRange` という語だけを持ち、署名辞書を持たないファイルを数える
- **THEN** `found` は 0

### Requirement: SPEC-WRITER-COMMON-ERRORS-012 配列の配置は、SubFilter ごとの条文で 3 つに分ける

読めた配列は、次の順で分ける（SHALL）。

1. どれかの組で、開始位置 + 長さがファイルの長さを超えるなら `doesNotFit`（§12.8.1、Table 255）。
2. SubFilter が `adbe.pkcs7.detached`・`adbe.pkcs7.sha1`（§12.8.3.3.1）、`ETSI.CAdES.detached`（§12.8.3.4.2、ETSI EN 319 142-1 §6.3 k）、`ETSI.RFC3161`（§12.8.5.2、同 §5.4.3）で組が 2 つ `[a0 a1 b0 b1]` なら、オフセット `a0 + a1` が `<`、`b0 - 1` が `>` のとき `fits`、そうでなければ `doesNotFit`。
3. それ以外は `notChecked`。

`b0 + b1` がファイルの長さと等しいことは求めない（SHALL。§12.8.1 の複数の署名）。ダイジェストは計算しない（SHALL）。

#### Scenario: 全体を書き直したファイルの配列は doesNotFit

- **WHEN** `ETSI.CAdES.detached` の署名を持つ文書を、署名の範囲を保たずに全体を書き直したファイル（`selfmade-pades-lta.pdf` を `qpdf in.pdf out.pdf` で書き直したもの）を数える
- **THEN** `found` は 1 以上で、`doesNotFit` は `found` と同じ

#### Scenario: 範囲がファイルの外を指す配列は doesNotFit

- **WHEN** `/ByteRange [0 1022 4862 6654]` を持つ 6,706 バイトのファイル（veraPDF コーパスの `6-1-12-t01-pass-a.pdf`）を数える
- **THEN** `found` は 1、`doesNotFit` は 1

#### Scenario: 署名したままのファイルの配列は fits

- **WHEN** `selfmade-pades-lta.pdf` と `dss-pades-5sigs-doctimestamp.pdf` を数える
- **THEN** どちらも `doesNotFit` と `notChecked` は 0 で、`fits` は `found` と同じ

#### Scenario: adbe.x509.rsa_sha1 は範囲の中なら notChecked

- **WHEN** `SubFilter` が `adbe.x509.rsa_sha1` で、範囲がファイルの中に収まる `/ByteRange` を持つファイル（`sig-x509-rsa-sha1.pdf`）を数える
- **THEN** `found` は 1、`notChecked` は 1、`doesNotFit` は 0

### Requirement: SPEC-WRITER-COMMON-ERRORS-013 SIGNED_PDF は配置の数を書き、合う配列があるときだけ preserveSignatures を案内する

暗号化されていない入力で `found` が 0 の文書は、署名の無い文書として扱う（SHALL）。`found` が 1 以上の文書は、フラグが無ければ `SIGNED_PDF` で断り、`detail.byteRanges` に `found`・`fits`・`doesNotFit`・`notChecked` を書く（SHALL）。`doesNotFit` が `found` より少なければ、`next_actions` を `retry_with_preserveSignatures`、`retry_with_allowBreakingSignatures` の順にし（SHALL。`action` と `example` の値は変えない）、`preserveSignatures: true` の呼び出しを通して、`doesNotFit` か `notChecked` が 1 以上なら成功の応答の `warnings` にその件数を書く（SHALL）。

#### Scenario: 一部の配列が合わないファイルへの preserveSignatures は通して件数を書く

- **WHEN** 書き直したファイルに署名を 1 本足したファイルを、`preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に合わない配列の件数がある

#### Scenario: すべての配列が合うファイルは今までどおり

- **WHEN** `selfmade-pades-lta.pdf` を `preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に `/ByteRange` についての項目が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-014 allowBreakingSignatures の成功は、署名辞書が出力に残ることを書く

`allowBreakingSignatures: true` で書いた成功の応答の `warnings` には、ファイル全体を書き直したことと、署名辞書が出力に残っていることを書く（SHALL）。

#### Scenario: allowBreakingSignatures の成功は署名辞書が残ることを書く

- **WHEN** `selfmade-pades-lta.pdf` を `allowBreakingSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`warnings` に署名辞書が出力に残っている旨の項目がある

### Requirement: SPEC-WRITER-COMMON-ERRORS-015 応答と説明文は、署名が有効であることを言わない

pdf-writer-mcp の応答（`error`・`hint`・`next_actions[].reason`・`warnings`）、ツールの説明文、`instructions` は、署名が有効であること、署名者が真正であること、増分更新が合わなくなった配置を直すこと、を言わない（SHALL）。`preserveSignatures` について書くのは、増分更新で追記し既存のバイトを書き換えないこと（§12.8.1 NOTE 1）と、署名の検証は pdf-verify-mcp の `verify_signatures` が行うことまでとする（SHALL）。`invalidate` は、writer 自身がファイル全体を書き直すことについての文に限って使う（SHALL）。

#### Scenario: 署名についての文に有効性の語が無い

- **WHEN** `tools/list` の説明文と `instructions`、`SIGNED_PDF` の本文、`preserveSignatures: true` の成功の応答を読む
- **THEN** どれにも `valid`・`intact`・`authentic`・`keep the signatures`・`keeping the signatures` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-016 どの配列も合わない文書への preserveSignatures は断る

`doesNotFit` が `found` と同じ文書（`found` は 1 以上）では、`SIGNED_PDF` の `next_actions` を `retry_with_allowBreakingSignatures` だけにし、`preserveSignatures: true` の呼び出しも `SIGNED_PDF` で断って出力を作らない（SHALL）。`error` と `hint` には、どの配列もこのファイル上で配置が合わないことと、書き直される前のファイルが残っていればそちらを使うことを書く（SHALL）。

#### Scenario: どの配列も合わないファイルへの preserveSignatures は断る

- **WHEN** `selfmade-pades-lta.pdf` を `qpdf in.pdf out.pdf` で書き直したファイルを、`preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** `code` は `SIGNED_PDF`、`detail.byteRanges.doesNotFit` は `detail.byteRanges.found` と同じで、出力ファイルは無く、`next_actions` に `retry_with_preserveSignatures` が無い
