## ADDED Requirements

### Requirement: SPEC-WRITER-PDFUA2-009 PDF/UA-2 の文書への添付に description が無いときは警告する

`attach_file` は、入力が PDF/UA-2 を宣言していて（XMP の `pdfuaid:part` が 2）、`description` が無いか空の文字列のとき、添付を今までどおり書いたうえで、応答の `warnings` に、ファイル指定辞書に `/Desc` が無いこと、PDF/UA-2 の検査（veraPDF の規則 `8.14.1-1`）で不適合になること、`description` を渡して呼び直す手を書く（SHALL）。添付を断らず、`/Desc` を自分で作らない（SHALL）。`description` を渡したとき、PDF/UA-2 を宣言していない文書のときは、この警告を書かない（SHALL）。

#### Scenario: PDF/UA-2 の文書に description なしで添付する

- **WHEN** `tagged: true`・`pdfVersion: "2.0"` で作った文書に、`description` を渡さずに `attach_file` を呼ぶ
- **THEN** 添付は書かれ、`warnings` に `description` と `8.14.1-1` を含む文がある

#### Scenario: PDF/UA-2 の文書に description つきで添付する

- **WHEN** 同じ文書に `description: "Source data"` を渡して `attach_file` を呼ぶ
- **THEN** `warnings` に `8.14.1-1` を含む文が無い

#### Scenario: PDF/UA-1 の文書に description なしで添付する

- **WHEN** `tagged: true`（PDF 1.7）で作った文書に、`description` を渡さずに `attach_file` を呼ぶ
- **THEN** `warnings` に `8.14.1-1` を含む文が無い
