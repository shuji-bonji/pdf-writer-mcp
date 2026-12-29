## MODIFIED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-013 SIGNED_PDF は配置の数を書き、合う配列があるときだけ preserveSignatures を案内する

暗号化されていない入力で `found` が 0 の文書は、署名の無い文書として扱う（SHALL）。`found` が 1 以上の文書は、フラグが無ければ `SIGNED_PDF` で断り、`detail.byteRanges` に `found`・`fits`・`doesNotFit`・`notChecked` を書く（SHALL）。`doesNotFit` が `found` より少なく、呼ばれたツールが `preserveSignatures` を引数に持つなら、`next_actions` を `retry_with_preserveSignatures`、`retry_with_allowBreakingSignatures` の順にし（SHALL。`action` と `example` の値は変えない）、`preserveSignatures: true` の呼び出しを通して、`doesNotFit` か `notChecked` が 1 以上なら成功の応答の `warnings` にその件数を書く（SHALL）。

#### Scenario: 一部の配列が合わないファイルへの preserveSignatures は通して件数を書く

- **WHEN** 書き直したファイルに署名を 1 本足したファイルを、`preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に合わない配列の件数がある

#### Scenario: すべての配列が合うファイルは今までどおり

- **WHEN** `selfmade-pades-lta.pdf` を `preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に `/ByteRange` についての項目が無い

## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-026 preserveSignatures を引数に持たないツールは、その呼び直しを案内しない

`tools/list` の `inputSchema` に `preserveSignatures` が無いツールが返す `SIGNED_PDF` は、`next_actions` に `retry_with_preserveSignatures` を書かず、`retry_with_allowBreakingSignatures` だけを書く（SHALL）。`hint` には、このツールがファイル全体を書き直すことと、`preserveSignatures: true` で増分更新として書けるツールの名前を書く（SHALL）。`preserveSignatures` を引数に持つツールの `SIGNED_PDF` は、013 と 016 のとおりにする（SHALL）。

#### Scenario: rotate_pages の SIGNED_PDF に preserveSignatures の呼び直しが無い

- **WHEN** 署名辞書を 1 つ持つ、配置の合う文書を、フラグなしで `rotate_pages` に渡す
- **THEN** `code` は `SIGNED_PDF`、`next_actions` の `action` は `retry_with_allowBreakingSignatures` の 1 つだけで、`hint` に `set_metadata` と `preserveSignatures` がある

#### Scenario: 案内に書く引数は、そのツールの inputSchema にある

- **WHEN** 既存の PDF を編集する各ツールに、同じ署名つきの文書をフラグなしで渡す
- **THEN** どのツールでも、`next_actions[].example` のキーは、そのツールの `tools/list` の `inputSchema.properties` にある

#### Scenario: set_metadata の SIGNED_PDF は今までどおり

- **WHEN** 同じ文書を、フラグなしで `set_metadata` に渡す
- **THEN** `next_actions[0].action` は `retry_with_preserveSignatures`、`next_actions[1].action` は `retry_with_allowBreakingSignatures`

### Requirement: SPEC-WRITER-COMMON-ERRORS-027 P が変更を許さない暗号化文書に、復号の例を書かない

鍵を導けた暗号化文書の `ENCRYPTED_PDF` は、暗号化辞書の `P` のビット 4（ISO 32000-2 §7.6.4.2 Table 22）が 0 のとき、`hint` に文書を復号するコマンドの例を書かない（SHALL）。そのときの `hint` には、文書の `P` が変更を許していないことと、読むだけなら pdf-reader-mcp と pdf-verify-mcp がそのまま読めることを書く（SHALL）。ビット 4 が 1 で署名辞書の無い文書への `hint` は、今までどおり復号の例を書く（SHALL）。

#### Scenario: ビット 4 が 0 の文書に rotate_pages を呼ぶ

- **WHEN** `V` 5・`R` 6 で利用者パスワードが空、`P` が -1324 の署名の無い文書を、`rotate_pages` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`hint` に `qpdf` と `--decrypt` が無く、`pdf-reader-mcp` がある

#### Scenario: ビット 4 が 1 の文書は今までどおり

- **WHEN** `V` 5・`R` 6 で利用者パスワードが空、`P` が -4 の署名の無い文書を、`rotate_pages` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`hint` に `qpdf --decrypt` がある
