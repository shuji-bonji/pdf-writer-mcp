# Tasks

## 1. 仕様

- [x] 1.1 ADDED output-version 011（/ModDate を書くとき xmp:ModifyDate を同じ時刻にする）
- [x] 1.2 ADDED output-version 012（XMP を読めないときは書き換えずに警告する）
- [x] 1.2b ADDED output-version 013（PDF/A-4 の文書の編集は Info 辞書を作らない。#110）
- [x] 1.3 R-14.3.4-5 と §12.8.2.2 Table 257 の原文を pdf-spec-mcp で確かめ、提案に書き足す（2026-12-29、Mac の pdf-spec-mcp 0.15.0）
- [ ] 1.4 承認のコミット（`approved`・`pr`）

## 2. 実装

- [ ] 2.1 XMP のパケットの `xmp:ModifyDate`・`xmp:MetadataDate` の値だけを置き換える関数（要素の形・属性の形）。`xmp:ModifyDate` が無ければ `</rdf:RDF>` の直前に `rdf:Description` を足す
- [ ] 2.1b PDF/A-4 を宣言していて `/PieceInfo` も `/Info` も無い文書では `touchModDate` が Info を作らない
- [ ] 2.2 `saveOpened` と `appendOpened` の `touchModDate` のあとで呼ぶ。`set_metadata`・`ensure_pdfa` の経路で 2 回書かないことを確かめる
- [ ] 2.3 受入テスト（011・012 の Scenario）。時刻は `SOURCE_DATE_EPOCH` を進めて作る。修正前のコードで落ちることを確かめる
- [ ] 2.4 暗号化文書（`tests/helpers/encrypted-specimens.ts`）への増分で、足した XMP を開き直して読めることを確かめる
- [ ] 2.5 承認署名つきの検体と、P=3 の認証署名つきの検体（`add_annotation`）に増分で編集し、pdfsig・pyHanko・`verify_signatures`・`verify_integrity` で前後を比べる
- [ ] 2.5b veraPDF で、PDF/A-3b・PDF/A-4 の文書を編集した出力が前と同じ結果になること、`pdfaid:part` を 1 にした検体で `6.7.3-8` が出ないことを確かめる
- [ ] 2.6 CHANGELOG（[Unreleased]）、CLAUDE.md の落とし穴

## 3. 取り込み

- [ ] 3.1 承認の後に `openspec archive sync-xmp-modify-date`
