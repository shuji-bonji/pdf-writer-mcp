## ADDED Requirements

### Requirement: SPEC-WRITER-ENSURE-PDFA-005 添付の無い入力への pdfa-4f を declarationRisks で知らせる

`flavour` が `pdfa-4f` で、入力のカタログの `/Names` に `/EmbeddedFiles` が無いか空のとき、`ensure_pdfa` は宣言を書いたうえで、`declarationRisks` に `code: "NO_EMBEDDED_FILE"` の項目を 1 つ入れる（SHALL）。項目の `measuredRuleId` は `ISO 19005-4:2020 6.9-5` とし、`detail` で `flavour: "pdfa-4"` で呼び直すか、先に `attach_file` で添付を足すことを案内する（SHALL）。`warnings` にも、この宣言が検査で落ちることを 1 行書く（SHALL）。`pdfa-4` と `pdfa-3b` では、添付が無くてもこの項目を出さない（SHALL）。根拠は veraPDF 1.30.0 の規則 `ISO 19005-4:2020 6.9-5` の実測（shuji-bonji/pdf-writer-mcp#48。PDF/A は pdf-spec-mcp のコーパスに無い）とする。

#### Scenario: 添付の無い文書に pdfa-4f

- **WHEN** 添付の無い文書に `flavour: "pdfa-4f"` で `ensure_pdfa` を呼ぶ
- **THEN** 成功し、`declarationRisks` に `code` が `NO_EMBEDDED_FILE`・`measuredRuleId` が `ISO 19005-4:2020 6.9-5` の項目がある

#### Scenario: 添付のある文書に pdfa-4f

- **WHEN** `attach_file` で添付を足した文書に `flavour: "pdfa-4f"` で呼ぶ
- **THEN** `declarationRisks` に `NO_EMBEDDED_FILE` が無い

#### Scenario: 添付の無い文書に pdfa-4

- **WHEN** 添付の無い文書に `flavour: "pdfa-4"` で呼ぶ
- **THEN** `declarationRisks` に `NO_EMBEDDED_FILE` が無い

### Requirement: SPEC-WRITER-ENSURE-PDFA-006 addedRequirements には足したものだけを挙げる

`ensure_pdfa` の `addedRequirements` には、入力に無く、このツールが出力に足したか変えたものだけを挙げる（SHALL）。入力の XMP の `pdfaid` の各項目が書こうとする値とすべて同じなら、pdfaid の項目を挙げない（SHALL）。PDF/A-4 で、入力にもともと Info 辞書が無ければ、Info 辞書を外した項目を挙げない（SHALL）。値が変わるとき（`pdfa-3b` の宣言を `pdfa-4` に書き換えるなど）は、今までどおり挙げる（SHALL）。

#### Scenario: 同じ flavour を 2 回かける

- **WHEN** `ensure_pdfa`（`pdfa-4`）の出力に、もう一度 `flavour: "pdfa-4"` で呼ぶ
- **THEN** `addedRequirements` に pdfaid の項目も Info 辞書の項目も無い

#### Scenario: 宣言を書き換える

- **WHEN** `ensure_pdfa`（`pdfa-3b`）の出力に、`flavour: "pdfa-4"` で呼ぶ
- **THEN** `addedRequirements` に `XMP pdfaid (part 4, rev 2020)` がある
