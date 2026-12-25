# 記録

## 確かめたこと（2026-12-25）

- 受入テスト `tests/pdfua2.test.ts` の `SPEC-WRITER-PDFUA2-009` 3 件。修正前の `src` では
  「PDF/UA-2 の文書に description なしで添付する」が落ちる。
- ビルドした writer を stdio で起動し、`create_text_pdf`（`tagged: true`・`pdfVersion: "2.0"`・フォント埋め込み）の
  出力に `attach_file` を呼び、verify の `validate_conformance`（`flavour: "pdfua-2"`、veraPDF 1.28.2）で検査した。
  - `description` なし: 警告が 1 件。veraPDF は 1722 / 1723 で、落ちたのは `ISO 14289-2:2024 8.14.1-1` だけ。
  - `description` つき: 警告なし。veraPDF は 1723 / 1723。

## 確かめていないこと

- **ISO 14289-2 の条文（tasks 1.2）。** クラウドに仕様書が無く、pdf-spec-mcp で原文を読んでいない。
  veraPDF は規則 `8.14.1-1` の説明に「The Desc entry shall be present on all file specification dictionaries
  present in the EmbeddedFiles name tree of a conforming document」と書いているが、これは veraPDF の文で、
  規格の原文と照らしていない。そのため警告・説明文・README・CHANGELOG は veraPDF の規則の番号だけを書いた。
- Acrobat での表示。

## 仕様の文と実際の動きの違い

- 要求は「`description` が無いか空の文字列のとき」と書いているが、空の文字列は引数の検査
  （`description` は 1 文字以上）が先に `INVALID_ARGUMENT` で断る。この動きは今回変えていない。
  警告が出るのは `description` を渡さなかったときだけである。実装は空の文字列も同じ条件で扱うので、
  引数の検査を緩めたときにも警告は出る。
