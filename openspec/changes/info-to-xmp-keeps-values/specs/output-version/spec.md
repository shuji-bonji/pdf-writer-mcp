## ADDED Requirements

### Requirement: SPEC-WRITER-OUTPUT-VERSION-008 Info から XMP に移すとき Creator と Producer の値を取り違えない

編集の出力を PDF 2.0 にするために Info 辞書の項目を XMP に移すとき（`merge_pdfs` の `pdfVersion`・`ensure_pdfa` の -4・`set_metadata`・`ensure_tagged`）、入力の `Creator` は `xmp:CreatorTool` に値のまま移し、入力に `Creator` が無ければ `xmp:CreatorTool` を書かない（SHALL）。`pdf:Producer` には writer の名前を書き、入力の `Producer` の値は warnings に書く（SHALL）。warnings は、値のまま移した項目と、置き換えた項目を分けて書く（SHALL）。根拠は ISO 32000-2 §14.3.3 Table 349（`Creator` は NOTE 5 で `xmp:CreatorTool`、`Producer` は NOTE 6 で `pdf:Producer`）。生成の 3 ツールは、今までどおり両方に writer の名前を書く。

#### Scenario: Creator と Producer を持つ PDF 1.7 を 2.0 で結合する

- **WHEN** Info に `Creator: Acme Word 10`・`Producer: Acme PDF Exporter 2.1` を持つ PDF 1.7 を、`merge_pdfs`（`pdfVersion: "2.0"`）で結合する
- **THEN** 出力の `xmp:CreatorTool` は `Acme Word 10`、`pdf:Producer` は writer の名前で、warnings に `Acme PDF Exporter 2.1` がある

#### Scenario: Creator の無い入力

- **WHEN** Info に `Creator` の無い PDF 1.7 を、`merge_pdfs`（`pdfVersion: "2.0"`）で結合する
- **THEN** 出力の XMP に `xmp:CreatorTool` が無い
