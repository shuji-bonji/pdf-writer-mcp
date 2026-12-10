## MODIFIED Requirements

### Requirement: SPEC-WRITER-ENSURE-TAGGED-003 PDF 2.0 の入力に PDF/UA-1 の宣言を書かない

`ensure_tagged` は、入力の版で名乗る PDF/UA の part を決め、版は変えない（SHALL）。入力の版（ヘッダーと `/Version`。ISO 32000-2 §7.5.2）が 2.0 以上なら PDF/UA-2 を名乗り、XMP に `pdfuaid:part` 2 と `pdfuaid:rev` 2024 を書く（SHALL。ISO 14289-2 §6.1）。2.0 未満なら PDF/UA-1 を名乗る（SHALL。ISO 14289-1 §6.1）。PDF/UA-2 で構造木を新たに作るときは、`Document` と `P` を PDF 2.0 の名前空間に置く（SHALL。PDFUA2-002）。PDF 2.0 の入力では Info 辞書に `Title` を書かず、題名は XMP の `dc:title` にだけ書く（SHALL。ISO 32000-2 §14.3.3）。warnings の「CLAIMS … NOT checked」には、名乗った part と、確かめる `flavour` を書く（SHALL）。

#### Scenario: PDF 2.0 で作った文書

- **WHEN** `create_text_pdf` を `pdfVersion: "2.0"` で作ったタグ無しの文書に `ensure_tagged` を呼ぶ
- **THEN** 成功し、ヘッダーは `%PDF-2.0` のまま、XMP の `pdfuaid:part` は 2、`pdfuaid:rev` は 2024 で、`Document` の `/NS` が PDF 2.0 の名前空間を指し、warnings に `pdfua-2` がある

#### Scenario: PDF 1.7 の文書は今までどおり

- **WHEN** `create_text_pdf` を既定の版で作った文書に `ensure_tagged` を呼ぶ
- **THEN** 成功し、出力の XMP に `pdfuaid:part` がある
