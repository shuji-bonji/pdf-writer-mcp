---
spec_id: WRITER
kind: common
introduced_by: rewrite-xref-form
---

## ADDED Requirements

### Requirement: SPEC-WRITER-REWRITE-XREF-FORM-001 全体を書き直す編集は、入力の最後の相互参照節の形で書く

ファイル全体を書き直して保存する編集（`preserveSignatures` を付けない `set_metadata`・`rotate_pages`・`add_bookmarks`・`add_annotation`・`attach_file`・`add_watermark`・`stamp_page_numbers`・`fill_form`・`flatten_form`・`tag_form_fields`・`ensure_tagged`・`ensure_pdfa`）は、入力の最後の相互参照節が相互参照ストリーム（ISO 32000-2 §7.5.8）なら相互参照ストリームで書き、入力に圧縮オブジェクト（§7.5.7）があればオブジェクトストリームも使う（SHALL）。最後の節が相互参照テーブル（§7.5.4）なら、相互参照テーブルで、オブジェクトストリームを使わずに書く（SHALL）。どちらの形でも、ヘッダーの版は変えない（SHALL）。

#### Scenario: 相互参照ストリームとオブジェクトストリームの入力は、同じ形で書く

- **WHEN** 相互参照ストリームとオブジェクトストリームを持つ PDF に `set_metadata` を呼ぶ
- **THEN** 成功し、出力の `startxref` は `/Type /XRef` のストリームを指し、出力に `/Type /ObjStm` がある

#### Scenario: 相互参照テーブルの入力は、相互参照テーブルで書く

- **WHEN** 相互参照テーブルだけを持つ PDF に `set_metadata` を呼ぶ
- **THEN** 成功し、出力の `startxref` は `xref` のキーワードを指し、出力に `/Type /XRef` も `/Type /ObjStm` も無い

### Requirement: SPEC-WRITER-REWRITE-XREF-FORM-002 最後の節が相互参照テーブルで圧縮オブジェクトを持つ入力は、圧縮を解いて相互参照テーブルで書く

最後の相互参照節が相互参照テーブルで、圧縮オブジェクトを持つ入力は、001 のとおり相互参照テーブルで書き、圧縮オブジェクトだったオブジェクトをオブジェクトストリームの外に書く（SHALL）。この形の入力は、trailer の `/XRefStm` が相互参照ストリームを指すハイブリッド参照の文書（§7.5.8.4 Table 19）と、相互参照ストリームの文書に相互参照テーブルの節が追記された文書である。出力の trailer に `/XRefStm` を書かず、出力に `/Type /XRef` と `/Type /ObjStm` のオブジェクトを残さない（SHALL）。圧縮オブジェクトだったオブジェクトは、出力でも同じ値で読める（SHALL）。`INVALID_PDF` にしない（SHALL）。

#### Scenario: ハイブリッド参照の文書を書き直す

- **WHEN** ヘッダーが `%PDF-1.4` で、最後の trailer に `/XRefStm` があり、Info 辞書とページの辞書がオブジェクトストリームの中にある PDF に `set_metadata`（`title: "T"`）を呼ぶ
- **THEN** 成功し、出力のヘッダーは `%PDF-1.4`、`startxref` は `xref` のキーワードを指し、出力に `/XRefStm`・`/Type /XRef`・`/Type /ObjStm` が無く、ページ数は入力と同じで、Info の `Title` は `T` である

#### Scenario: ハイブリッド参照の文書に添付する

- **WHEN** 同じ PDF に `attach_file` を呼ぶ
- **THEN** 成功し、結果の `attachments` に添付の名前があり、出力に `/Type /ObjStm` が無い

#### Scenario: 相互参照ストリームの文書に相互参照テーブルの節が追記された文書を書き直す

- **WHEN** 相互参照ストリームとオブジェクトストリームを持ち、その後ろに相互参照テーブルの節（`/Prev` が相互参照ストリームを指し、`/XRefStm` は無い）が追記された PDF に `rotate_pages` を呼ぶ
- **THEN** 成功し、出力の `startxref` は `xref` のキーワードを指し、出力に `/Type /XRef` と `/Type /ObjStm` が無い
