---
spec_id: WRITER
kind: common
introduced_by: tagged-line-word-breaks
---
# word-breaks Specification

## Purpose
生成ツールが文字を組んで書くとき、行の切れ目に語を分ける文字を文字の並びに残す規則（ISO 32000-2 §14.8.2.6.2）。

## Requirements

### Requirement: SPEC-WRITER-WORD-BREAKS-001 折り返した位置の空白を文字の並びに残す

文字を組んで書く生成ツールは、空白の位置で行を折り返したとき、その空白を前の行の表示文字列の末尾に残す（SHALL）。空白の無い位置での折り返し（日本語の文の途中など）では、空白を足さない（SHALL）。根拠は ISO 32000-2 §14.8.2.6.2（語の区切りが表示文字列の末尾に当たる場合も、語を分ける文字が文字の並びに在ること）。

#### Scenario: 英字の長い 1 行

- **WHEN** 空白で区切った英字の語を 30 個並べた 1 行を、`create_text_pdf`（`tagged: true`）に渡す
- **THEN** 折り返したどの行も、最後の行を除いて、表示文字列が U+0020 で終わる

### Requirement: SPEC-WRITER-WORD-BREAKS-002 入力の改行で分けた行のあいだに空白を置く

文字を組んで書く生成ツールは、入力の改行で分けた行を同じ構造要素に入れるとき、前の行の表示文字列の末尾に SPACE（U+0020）を足す（SHALL）。見た目は変えない（SHALL）。根拠は SPEC-WRITER-WORD-BREAKS-001 と同じ。

#### Scenario: 3 行の入力

- **WHEN** `Line one ends here`・`Second line starts`・`Third line` の 3 行を改行で区切って、`create_text_pdf`（`tagged: true`）に渡す
- **THEN** 1 行目と 2 行目の表示文字列は U+0020 で終わり、3 行目は終わらない
