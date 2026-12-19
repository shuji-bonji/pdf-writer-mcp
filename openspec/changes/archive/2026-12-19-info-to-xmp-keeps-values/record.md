# 記録: info-to-xmp-keeps-values

- 版: 実装の時点で pdf-writer-mcp 0.37.1（main `5a5a125`）。OpenSpec 1.14.1。版は proposal の案どおり minor（リリース時に決める）
- きっかけ: #49。仕様 PR は #74（2026-12-19 承認・マージ）
- 人が判断した箇所（2026-12-19、#74 の承認）: `pdf:Producer` は writer の名前にし、入力の値は warnings に書く。入力に `Creator` が無ければ `xmp:CreatorTool` を書かない。対象は `merge_pdfs`（`pdfVersion`）・`ensure_pdfa`（-4）・`set_metadata`・`ensure_tagged`（PDF 2.0 の入力）で、生成の 3 ツールは変えない。版は minor の案
- 受入テスト: `tests/info-to-xmp-keeps-values.test.ts`（6 件。tasks.md の 2.1〜2.4）
- 実装を外して（`src/` を main に戻して）受入テストが落ちることを確かめた: 6 件のうち 5 件が落ちる（生成の 3 ツールの 1 件は元から通る）
- 再現（tasks.md の 4.2・#49 の手順）: Info に `Creator: Acme Word 10`・`Producer: Acme PDF Exporter 2.1` を持つ PDF 1.7 と、`create_text_pdf` の PDF 2.0 を `merge_pdfs`（`pdfVersion: "2.0"`）で結合し、pdf-reader-mcp の `get_metadata` で読んだ
  - 0.37.1: `creator`・`producer` とも `@shuji-bonji/pdf-writer-mcp/0.37.1`。warnings は「Title, Creator, Producer were moved to XMP」
  - このブランチ: `creator` は `Acme Word 10`、`producer` は writer の名前。warnings は「Title, Creator were moved to XMP with their values」と、Producer を置き換えた 1 文（元の値を含む）
- 原因（実装のときに分かったこと）: 2 つ目の入力（writer の 2.0）の XMP が先勝ちで運ばれ、その `xmp:CreatorTool`・`pdf:Producer`（どちらも writer の名前）が、移そうとした Info の値より優先されていた。XMP も `Creator` も無い入力では、XMP を組み立てる関数が `xmp:CreatorTool` に writer の名前を入れていた
- 実装: `xmp-cos.ts` に `infoMoveValues`（Info の Creator と writer の名前を「指示された値」として渡す）と `producerReplacedNote`（warnings の 1 文）を置き、4 つの経路から使う。`pdf:Producer` を指示で書き換えられる項目に足した
- 仕様と実装のずれ・広げたところ:
  - `syncXmpWithInfo`・`createXmpFromInfo` で、Info に `Creator` が無く XMP にも `xmp:CreatorTool` が無いときに writer の名前を書く既定をやめた。Info を移さない経路（PDF 1.7 への `set_metadata` など）でも、`xmp:CreatorTool` が新しく書かれなくなる
  - `ensure_tagged` は XMP を組み立て直すので、`xmp:CreatorTool` は Info の `Creator`、無ければ入力の XMP の `xmp:CreatorTool` を書く（PDF 1.x の入力でも同じ。今までは常に writer の名前だった）。`pdf:Producer` は PDF 2.0 の入力でだけ書く
  - `ensure_pdfa` の PDF/A-3b は Info を外さないので、対象にしていない
