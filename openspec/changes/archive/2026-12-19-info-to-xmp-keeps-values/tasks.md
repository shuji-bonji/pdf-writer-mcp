## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜4

## 2. 受入テストを先に書く

- [x] 2.1 Info に `Creator`・`Producer`（writer 以外の値）を持つ PDF 1.7 を `merge_pdfs`（`pdfVersion: "2.0"`）にかけ、`xmp:CreatorTool` が入力の `Creator`、`pdf:Producer` が writer の名前、warnings に入力の `Producer` の値があることを確かめる（今は落ちる）
- [x] 2.2 `Creator` の無い入力で、`xmp:CreatorTool` が書かれないことを確かめる（今は落ちる）
- [x] 2.3 `ensure_pdfa`（-4）・`set_metadata`・`ensure_tagged` でも同じであることを確かめる
- [x] 2.4 `create_text_pdf`（`pdfVersion: "2.0"`）は今までどおり両方に writer の名前を書くことを確かめる

## 3. 実装

- [x] 3.1 `page-ops-cos.ts`・`xmp-cos.ts`・`edit-metadata.ts` の Info から XMP への移し替えで、値と項目の対応を直し、warnings を書き分ける
- [x] 3.2 README（英・日）、CHANGELOG
- [x] 3.3 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npm test`（フォントあり・なし）、`openspec validate --all`、`spec-ids check`
- [x] 4.2 #49 の手順を pdf-reader-mcp の `get_metadata` で読み戻し、`creator`・`producer` を確かめる
