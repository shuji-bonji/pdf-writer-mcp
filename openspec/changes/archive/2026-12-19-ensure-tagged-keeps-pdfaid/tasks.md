## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜3

## 2. 受入テストを先に書く

- [x] 2.1 `ensure_pdfa`（`pdfa-4`）の出力に `ensure_tagged` をかけ、出力の XMP に `pdfaid:part` 4 と `pdfaid:rev` 2020 が残ることを確かめる（今は落ちる）
- [x] 2.2 PDF/A-2 を宣言した 1.7 の入力でも、`pdfaid:part`・`pdfaid:conformance` が残ることを確かめる

## 3. 実装

- [x] 3.1 `edit-ensure-tagged.ts` の XMP の書き直しで、入力の `pdfaid` を運ぶ（`xmp-carry.ts` を使う）
- [x] 3.2 README（英・日）、CHANGELOG
- [x] 3.3 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npm test`（フォントあり・なし）、`openspec validate --all`、`spec-ids check`
- [ ] 4.2 手元で veraPDF にかけ、PDF/A-4 と PDF/UA-2 の両方で測る
