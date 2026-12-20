---
spec_id: WRITER
kind: tool
introduced_by: inherit-button-opt
---
# form-options Specification

## Purpose

`fill_form` とフォームのフィールドの一覧が、ラジオと選択フィールドの選択肢（`/Opt`。ISO 32000-2 §12.7.5.2.3 Table 230・§12.7.5.4 Table 234）をどこから読むかを定めます。

起こした範囲は `/Opt` の読み方だけです。`fill_form` のほかの振る舞い（値の型・チェックボックス・外観の作り直し・`flatten`）は、`tests/form.test.ts` にテストがありますが、まだ起こしていません。

## Requirements

### Requirement: SPEC-WRITER-FORM-OPTIONS-001 ラジオの /Opt は祖先から継ぎ、選択フィールドの /Opt は継がない

`fill_form` と、フォームのフィールドを並べる処理（`fill_form` の `UNKNOWN_OPTION` の `detail.availableOptions`、`tag_form_fields` の一覧）は、ラジオの `/Opt` を祖先のフィールドから継いで読む（SHALL。ISO 32000-2 §12.7.5.2.3 Table 230 の inheritable）。ラジオの選択肢は `/Opt` の書き出し値で、`/Opt` が無いときだけ各 Widget の「入」の状態の名前にする（SHALL）。選択フィールドの `/Opt`（§12.7.5.4 Table 234）はフィールド自身の辞書から読み、祖先から継がない（SHALL）。

#### Scenario: 祖先の /Opt の書き出し値で記入できる

- **WHEN** 祖先のフィールド `group` だけが `/Opt [(red) (blue)]` を持ち、Widget の「入」の状態の名前が `/0`・`/1` のラジオ `group.color` に、`fill_form` で `{ "group.color": "blue" }` を渡す
- **THEN** 記入でき、出力を読み戻すと `group.color` の値は `blue`

#### Scenario: 選択フィールドの /Opt は継がない

- **WHEN** 祖先のフィールド `group` だけが `/Opt [(a) (b)]` を持つ選択フィールド `group.pick` の文書のフィールドを並べる
- **THEN** `group.pick` の選択肢は空
