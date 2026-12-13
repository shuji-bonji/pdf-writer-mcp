## ADDED Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-008 フォームの引数の誤りは INVALID_ARGUMENT にし、使える名前と選択肢を detail に書く

`fill_form` の `fields` と `tag_form_fields` の `labels` が文書のフォームと合わないときは、`INVALID_ARGUMENT`（`retryable: true`）を返し、出力のファイルを作らない（SHALL）。`detail.reason` に理由（`UNKNOWN_FIELD`・`VALUE_TYPE_MISMATCH`・`UNKNOWN_OPTION`・`FIELD_NOT_FILLABLE`）、`detail.field` に渡された名前を書く（SHALL）。`UNKNOWN_FIELD` は `detail.availableFields`（`{ name, kind }` の配列）、`UNKNOWN_OPTION` は `detail.availableOptions`（文字列の配列）を持ち、どちらも最初の 1,000 件までで、全体の数を `detail.count` に書く（SHALL）。`error` の文は変えない（SHALL）。

#### Scenario: fill_form に無いフィールド名を渡すと、使える名前を detail に書く

- **WHEN** フィールドが `user.name`（text）・`agree`（checkbox）・`plan`（dropdown）・`color`（radio）の文書に、`fill_form` の `fields` を `{ "__probe__": "x" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `UNKNOWN_FIELD`、`detail.field` は `__probe__`、`detail.availableFields` は `[{ "name": "user.name", "kind": "text" }, { "name": "agree", "kind": "checkbox" }, { "name": "plan", "kind": "dropdown" }, { "name": "color", "kind": "radio" }]`、`detail.count` は 4 で、出力のファイルは無い

#### Scenario: 種類に合わない値は VALUE_TYPE_MISMATCH

- **WHEN** 同じ文書に、`fill_form` の `fields` を `{ "agree": "maybe" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `VALUE_TYPE_MISMATCH`、`detail.field` は `agree`

#### Scenario: 選択肢に無い値は、選択肢を detail に書く

- **WHEN** 同じ文書に、`fill_form` の `fields` を `{ "plan": "__none__" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `UNKNOWN_OPTION`、`detail.field` は `plan`、`detail.availableOptions` は `plan` の選択肢の表示名の配列、`detail.count` はその数

#### Scenario: 署名フィールドに値を渡すと FIELD_NOT_FILLABLE

- **WHEN** 署名フィールドを持つ文書に、`fill_form` の `fields` でその署名フィールドの名前を渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FIELD_NOT_FILLABLE`、`detail.field` はその名前

#### Scenario: tag_form_fields の labels に無いフィールド名を渡したときも同じ

- **WHEN** 最初の Scenario の文書に、`tag_form_fields` の `labels` を `{ "__probe__": "x" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `UNKNOWN_FIELD`、`detail.field` は `__probe__`、`detail.availableFields` は最初の Scenario と同じ配列
