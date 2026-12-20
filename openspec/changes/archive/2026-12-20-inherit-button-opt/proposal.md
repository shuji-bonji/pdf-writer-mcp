---
approved: 2026-12-21
pr: 94
implementation: required
targets: [form-options]
---

# Proposal

## Why

pdf-reader-mcp#130 の writer 側です。`fill_form` と、フォームのフィールドを並べる処理（`listFields`）は、ラジオの `/Opt` をフィールド自身の辞書からしか読みません。`/Opt` を祖先のフィールドに置いたラジオでは、次のことが起きます。

- 一覧の選択肢が、書き出し値（`red`・`blue`）ではなく状態の名前（`0`・`1`）になる。
- `fill_form` に書き出し値の `blue` を渡すと、`UNKNOWN_OPTION` で断られる。

ISO 32000-2 §12.7.5.2.3 Table 230 の `Opt` は「(Optional; inheritable; PDF 1.4)」です。選択フィールドの `/Opt`（§12.7.5.4 Table 234）は「(Optional)」で、inheritable とは書かれていません。

pdf-reader-mcp の `inspect_form` は、pdf-reader-mcp#132 で祖先の `/Opt` を読むように直します。reader の仕様（SPEC-READER-INSPECT-FORM-003）は「`inspect_form` で読んだ値を `fill_form` にそのまま渡せる」と約束しているので、writer も同じ読み方にします。本人が選択しました（2026-12-20 23:53 JST）。

## What Changes

- 新しい capability `form-options`（ADDED 001）: ラジオの `/Opt` は祖先から継ぎ、選択フィールドの `/Opt` は継がない。
- 実装: `acroform-read.ts` の `radioExportValues`（`FT`・`Ff`・`V` と同じ `inherited` で `/Opt` を読む）を、一覧（`radioOptions`・`radioSelected`）と記入（`acroform-write.ts` の `radioOptionNames`）の両方が使う。

変えないもの: 選択フィールドの読み方、チェックボックス、エラーの `code` と文。

版の案: 0.42.2（patch。不具合の修正）。

## 条文

pdf-spec-mcp（本人の Mac のローカル版）で引きました（2026-12-20）。

| 条文 | 使うところ |
| --- | --- |
| §12.7.5.2.3 Table 230 `Opt` | ボタンのフィールドの `/Opt` は inheritable |
| §12.7.5.4 Table 234 `Opt` | 選択フィールドの `/Opt` は Optional（inheritable と書かれていない） |

## 人が判断すること

1. **capability を新しく起こす。** `fill_form` の値の読み書きを定めた capability がまだ無いので、`form-options` を作りました。フォームのほかの振る舞い（値の型・チェックボックス）は、この PR では要求にしていません。
2. **1 本の PR で仕様と実装を出す**（AGENTS.md）。承認のコミットの後に archive します。
