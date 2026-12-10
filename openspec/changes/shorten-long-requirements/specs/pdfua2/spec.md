## MODIFIED Requirements

### Requirement: SPEC-WRITER-PDFUA2-001 タグ付きの PDF 2.0 は PDF/UA-2 を宣言する

生成 3 ツール（`create_text_pdf`・`create_markdown_pdf`・`create_table_pdf`）に `tagged: true` と `pdfVersion: "2.0"` を渡したとき、ヘッダーを `%PDF-2.0` にし、XMP に `pdfuaid:part` 2 と `pdfuaid:rev` 2024 を書く（SHALL）。`pdfuaid` を記述する拡張スキーマ（`pdfaExtension`）には `rev` のプロパティも書く（SHALL）。`pdfVersion` を渡さないとき（1.7）は `pdfuaid:part` 1 だけを書き、`rev` は書かない（SHALL）。根拠は ISO 14289-2 §5 Table 1（`part` と `rev` は Required。`rev` は発行年の 4 桁）と §6.1（版は 2.0）、ISO 14289-1 §6.1（版は 1.0〜1.7）。PDF/UA-1 のときと同じく、適合を確かめていないことは warnings に書かない。

#### Scenario: tagged と pdfVersion 2.0 で PDF/UA-2 の宣言を書く

- **WHEN** `create_text_pdf` に `tagged: true`・`pdfVersion: "2.0"`・`title`・`lang` を渡す
- **THEN** 成功し、ヘッダーは `%PDF-2.0`、XMP の `pdfuaid:part` は 2、`pdfuaid:rev` は 2024 で、拡張スキーマに `rev` の名前がある

#### Scenario: 既定の版では PDF/UA-1 のまま

- **WHEN** 同じ引数から `pdfVersion` を除いて呼ぶ
- **THEN** ヘッダーは `%PDF-1.7`、XMP の `pdfuaid:part` は 1 で、`pdfuaid:rev` は無い

### Requirement: SPEC-WRITER-PDFUA2-006 PDF/UA-2 の文書に足すしおりは structure destination で書く

`add_bookmarks` の入力の XMP が `pdfuaid:part` 2 を宣言しているとき、しおりの行き先を `/A << /S /GoTo /D [ページ /XYZ null null null] /SD [構造要素 /XYZ null null null] >>` で書き、`/Dest` を書かない（SHALL。ISO 14289-2 §8.8、ISO 32000-2 §12.6.4.2 Table 202・Table 151）。`/D` は、`SD` を知らないビューアのために残す。構造要素は、そのページの親配列（ParentTree の `/StructParents` の値）に並ぶ要素を MCID の順に見て、§12.3.2.3 の手順で同じページに戻る最初のものにする（SHALL）。どの要素も戻らないページのしおりは `/Dest [ページ …]` で書き、PDF/UA-2 の検査で落ちることを warnings で名指す（SHALL）。PDF/UA-2 を宣言していない入力では `/Dest [ページ …]` だけを書く（SHALL）。

#### Scenario: PDF/UA-2 の文書にしおりを足す

- **WHEN** PDF/UA-2 で作った 1 ページの文書に、1 ページ目を指す `add_bookmarks` を呼ぶ
- **THEN** しおりの項目に `/Dest` が無く、`/A` の `/S` は `GoTo`、`/D` の先頭は 1 ページ目、`/SD` の先頭は構造要素で、warnings に `8.8` を含む文が無い

#### Scenario: 前のページから続く要素は選ばない

- **WHEN** 段落が 1 ページ目から 2 ページ目へ続く PDF/UA-2 の文書に、2 ページ目を指すしおりを足す
- **THEN** `/SD` の要素は §12.3.2.3 の手順で 2 ページ目に着き、その段落ではない

#### Scenario: 構造要素の内容が無いページ

- **WHEN** 構造要素の内容を 1 つも持たないページを含む PDF/UA-2 の文書で、そのページを指すしおりを足す
- **THEN** 成功し、そのしおりは `/Dest` の先頭がそのページで、warnings に `8.8` と、そのしおりの題名を含む文がある

#### Scenario: PDF/UA-1 の文書は今までどおり

- **WHEN** PDF/UA-1 で作った文書に `add_bookmarks` を呼ぶ
- **THEN** しおりの項目に `/Dest` があり `/A` が無く、warnings に `8.8` を含む文が無い
