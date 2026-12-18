## ADDED Requirements

### Requirement: SPEC-WRITER-ENSURE-TAGGED-005 入力の PDF/A の宣言を出力に残す

`ensure_tagged` は、入力の XMP にある PDF/A の宣言（`pdfaid:part`・`pdfaid:conformance`・`pdfaid:rev`・`pdfaid:amd`）を、値を変えずに出力の XMP に残す（SHALL）。このツールが書くのは `pdfuaid` と `dc:title` で、PDF/A の宣言を消すことも書き換えることもしない（SHALL）。応答の `output.declares` は、残した PDF/A の宣言と、書いた PDF/UA の宣言の両方を持つ（SHALL）。

#### Scenario: PDF/A-4 の文書をタグ付けしても PDF/A-4 の宣言が残る
- **WHEN** `ensure_pdfa`（`flavour: "pdfa-4"`）の出力に `ensure_tagged` をかける
- **THEN** 出力の XMP に `pdfaid:part` 4 と `pdfaid:rev` 2020 があり、`output.declares` は `{ pdfa: "4", pdfua: 2 }`

#### Scenario: PDF/A-2b の文書をタグ付けしても PDF/A-2b の宣言が残る
- **WHEN** PDF/A-2b を宣言した PDF 1.7 の文書に `ensure_tagged` をかける
- **THEN** 出力の XMP に `pdfaid:part` 2 と `pdfaid:conformance` B があり、`output.declares` は `{ pdfa: "2b", pdfua: 1 }`
