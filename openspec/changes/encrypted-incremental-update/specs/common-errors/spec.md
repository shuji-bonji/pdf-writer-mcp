## REMOVED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-004 編集の入口は、暗号化を署名より先に確かめる

**Reason**: 暗号化された文書を「どのフラグでも断る」としていたが、`preserveSignatures: true` の編集を増分更新で書けるようにする（#95）。「実行できない再試行を案内しない」は 022 が引き継ぐ。

**Migration**: SPEC-WRITER-COMMON-ERRORS-022 を見る。暗号化されていない署名付き文書が `SIGNED_PDF` になることは変わらない。

### Requirement: SPEC-WRITER-COMMON-ERRORS-005 暗号化文書の拒否は、鍵を導けたかを分けて返す

**Reason**: `detail.keyDerived` を `detail.encryption` にまとめ、増分で書ける文書には `preserveSignatures` を案内するように変える（#95）。

**Migration**: SPEC-WRITER-COMMON-ERRORS-023 を見る。`detail.keyDerived` は `detail.encryption.keyDerived` に移る。`detail.byteRanges` は変わらない。

## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-022 暗号化を署名より先に確かめ、増分で書けない編集は ENCRYPTED_PDF で断る

既存の PDF を編集するツールは、trailer の `/Encrypt`（ISO 32000-2 §7.5.5 Table 15）を、署名の確認より先に確かめる（SHALL）。暗号化された文書は、SPEC-WRITER-INCREMENTAL-UPDATE-006 の条件で増分更新として書けるときだけ編集し、それ以外は `allowBreakingSignatures` の有無にかかわらず `ENCRYPTED_PDF` で断る（SHALL）。`next_actions` に `retry_with_preserveSignatures` を書くのは、`preserveSignatures: true` を付けて呼び直せば 006 と 024 の条件を満たすときだけにする（SHALL）。

#### Scenario: 増分で書ける暗号化文書に preserveSignatures が無ければ、呼び直しを案内する

- **WHEN** `V` 5・`R` 6・`AESV3`・`P` -4 で、空の利用者パスワードで暗号化された文書を、`preserveSignatures` を付けずに `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`next_actions[0].action` は `retry_with_preserveSignatures`

#### Scenario: 増分で書けないツールは、呼び直しを案内しない

- **WHEN** 同じ文書を `rotate_pages` と `merge_pdfs` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`next_actions` に `retry_with_preserveSignatures` が無い

#### Scenario: allowBreakingSignatures では通らない

- **WHEN** 同じ文書を、`allowBreakingSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`

#### Scenario: 暗号化されていない署名付き文書は今までどおり SIGNED_PDF

- **WHEN** `/ByteRange` を含む暗号化されていない文書を `set_metadata` に渡す
- **THEN** `code` は `SIGNED_PDF` で、`next_actions[0].action` は `retry_with_preserveSignatures`

### Requirement: SPEC-WRITER-COMMON-ERRORS-023 ENCRYPTED_PDF は、増分で書けるかと、書けない理由を detail.encryption に書く

`ENCRYPTED_PDF` の `detail.encryption` に、`keyDerived`（空の利用者パスワードで鍵を導けたか）と `appendable`（増分で書ける文書か）を真偽値で書く（SHALL）。鍵を導けたときは `v`・`r`・`p`（暗号化辞書の値）も書く（SHALL）。`appendable` が `false` のときは `reason` に `KEY_NOT_DERIVED`・`UNSUPPORTED_ENCRYPTION`・`PERMS_MISMATCH`・`BROKEN_CHAIN` のどれかを書く（SHALL）。署名辞書を持つ文書では、今までどおり `detail.byteRanges` を書き、`hint` に復号のコマンドの例を書かない（SHALL）。

#### Scenario: 鍵を導けない文書

- **WHEN** 利用者パスワード付きで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption.keyDerived` は `false`、`appendable` は `false`、`reason` は `KEY_NOT_DERIVED` で、`hint` に `password` がある

#### Scenario: V 4・AESV2 の文書は増分で書けない

- **WHEN** `V` 4・`R` 4・`AESV2` で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption` の `v` は 4、`appendable` は `false`、`reason` は `UNSUPPORTED_ENCRYPTION`

#### Scenario: Perms と P が合わない文書は断る

- **WHEN** `V` 5・`R` 6 で、`Perms` を復号した値と `P` が合わない文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption.reason` は `PERMS_MISMATCH`

#### Scenario: 署名辞書を持つ暗号化文書は、復号の例を出さない

- **WHEN** `P` -4 で暗号化され、配列として読める `/ByteRange` を 1 つ持つ文書を、`preserveSignatures` を付けずに `set_metadata` に渡す
- **THEN** `detail.byteRanges.found` は 1、`detail.encryption.appendable` は `true` で、`hint` に `qpdf` と `--decrypt` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-024 P が許さない操作は ENCRYPTION_PERMISSION_DENIED で断る

暗号化文書への増分更新は、暗号化辞書の `P`（ISO 32000-2 §7.6.4.2 Table 22）で、ツールが要るビットがすべて 1 のときだけ書く（SHALL）。要るビットは、`add_bookmarks` が 11、`add_annotation` が 6（タグ付きの文書では 6 と 4）、`tag_form_fields` が 6 と 4、`set_metadata`・`attach_file`・`ensure_tagged`・`stamp_page_numbers`・`add_watermark` が 4 とする（SHALL）。足りないときは `ENCRYPTION_PERMISSION_DENIED`（`retryable: false`）で断り、`detail` に `p`・`requiredBits`・`missingBits` を書き、出力を書かない（SHALL）。この検査は DocMDP の検査（§12.8.2.2）より先に行い、両方を通った編集だけを書く（SHALL）。

#### Scenario: 内容の変更を許さない文書への set_metadata を断る

- **WHEN** `P` -1324（ビット 4・6・9・11 が 0）で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTION_PERMISSION_DENIED`、`retryable` は `false`、`detail.p` は -1324、`detail.requiredBits` は `[4]`、`detail.missingBits` は `[4]` で、出力のファイルは無い

#### Scenario: 組み立てだけを許す文書には、しおりだけを足せる

- **WHEN** `P` -300（ビット 11 だけが 1）で暗号化された文書を、`preserveSignatures: true` を付けて `add_bookmarks` と `set_metadata` に渡す
- **THEN** `add_bookmarks` は成功し、`set_metadata` は `ENCRYPTION_PERMISSION_DENIED` になる

#### Scenario: 注釈を許す文書でも、タグ付きなら内容の変更の許可が要る

- **WHEN** `P` -1036（ビット 6 と 9 が 1、ビット 4 が 0）で暗号化された、タグの無い文書とタグ付きの文書を、`preserveSignatures: true` を付けて `add_annotation` に渡す
- **THEN** タグの無い文書は成功し、タグ付きの文書は `ENCRYPTION_PERMISSION_DENIED` で `detail.missingBits` は `[4]` になる

### Requirement: SPEC-WRITER-COMMON-ERRORS-025 ENCRYPTION_PERMISSION_DENIED は、許可を回避する手を案内しない

`ENCRYPTION_PERMISSION_DENIED` の `hint` と `next_actions` に、文書を復号するコマンドの例と、`allowBreakingSignatures` での呼び直しを書かない（SHALL）。`hint` には、文書の `P` がその操作を許していないこと、pdf-writer-mcp は利用者アクセス（空の利用者パスワード）で開くこと、読むだけなら pdf-reader-mcp と pdf-verify-mcp がそのまま読めることを書く（SHALL）。

#### Scenario: hint に復号の例が無い

- **WHEN** `P` -1324 で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `hint` に `qpdf` と `--decrypt` が無く、`pdf-reader-mcp` があり、`next_actions` に `retry_with_allowBreakingSignatures` が無い
