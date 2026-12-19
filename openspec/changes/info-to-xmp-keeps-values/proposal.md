---
approved: 2026-12-19
pr: 74
implementation: required
targets: [output-version]
---

# Proposal

## Why

PDF 2.0 に変換するときに Info 辞書の項目を XMP に移す処理で、入力の `Creator` と `Producer` の値が消え、両方に writer の名前が入ります（shuji-bonji/pdf-writer-mcp#49）。warnings は「The Info entries Title, Creator, Producer were moved to XMP」と書くので、利用者は値が移ったと読みます。

2026-12-19 に 0.37.1 で再現しました。Info に `Creator: Acme Word 10`・`Producer: Acme PDF Exporter 2.1` を持つ PDF 1.7 と PDF 2.0 の文書を `merge_pdfs`（`pdfVersion: "2.0"`）で結合し、pdf-reader-mcp の `get_metadata` で読むと、`creator` も `producer` も `@shuji-bonji/pdf-writer-mcp/0.37.1`（どちらも `metadataSources` は `xmp`）でした。#49 の時点（0.31.1）では `pdf:Producer` が無く `producer` が `null` でしたが、今は `pdf:Producer` はあり、値が入力のものではありません。

ISO 32000-2 §14.3.3 Table 349: `Creator` は元の文書を作った処理系（XMP では `xmp:CreatorTool`。NOTE 5）、`Producer` は PDF に変換した処理系（XMP では `pdf:Producer`。NOTE 6）。

## What Changes

- output-version（ADDED 008）: Info から XMP に移すとき、入力の `Creator` は `xmp:CreatorTool` に値のまま移す。入力に `Creator` が無ければ `xmp:CreatorTool` を書かない。`pdf:Producer` には writer の名前を書き、入力の `Producer` の値は warnings に書く。warnings は、移したもの（Creator など）と置き換えたもの（Producer）を分けて書く。

## 人が判断すること

1. **`pdf:Producer` に何を書くか**（#49 の「期待すること」の 2）。案は「writer の名前」です。Table 349 の定義では Producer は「PDF に変換した処理系」で、PDF 2.0 に書き出したのは writer です。入力の値は warnings に残します。もう 1 つの案は「入力の値を残す」で、元の変換の記録は残りますが、ファイルを書いた処理系の記録が無くなります。
2. **入力に `Creator` が無いとき**。案は「`xmp:CreatorTool` を書かない」です。今は writer の名前が入り、元の文書を作った処理系が writer であるかのように読めます。
3. **対象の経路**: `merge_pdfs`（`pdfVersion`）・`ensure_pdfa`（-4）・`set_metadata`・`ensure_tagged`（PDF 2.0 の入力）。生成の 3 ツール（`create_*`）は、writer が元の文書も作るので、今までどおり両方に writer の名前を書きます。
4. **版**: 出力の XMP が変わるので minor の案です。

## Impact

- PDF 2.0 に変換した出力の `xmp:CreatorTool` が、入力の `Creator`（無ければ項目なし）になる
- warnings の文が変わる
