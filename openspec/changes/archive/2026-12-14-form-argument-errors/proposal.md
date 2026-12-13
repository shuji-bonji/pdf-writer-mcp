---
approved: 2026-12-12
pr: 62
implementation: required
targets: [common-errors]
---

# Proposal

## Why

`fill_form` の `fields` に、フォームに無い名前を渡すと `INTERNAL_ERROR`（`retryable: false`）が返ります（#51。Grok Build の評価 G-52、pdf-writer-mcp 0.31.1）。

```
code:  INTERNAL_ERROR
error: Form field "__probe__" not found. Available fields: user.name (text), agree (checkbox), plan (dropdown), color (radio)
```

文は原因と使える名前まで書いていて、引数を直せば通ります。`retryable` は `code` ごとに固定（SPEC-WRITER-COMMON-ERRORS-002）なので、`code` で分岐するエージェントは、ここで再試行をやめます。

### 原因（0.35.1 の `src/` を読んだ）

フォームの引数の誤りを、`PdfWriterError` ではなく素の `Error` で投げています。素の `Error` は、`src/errors.ts` の応答を組む関数が `INTERNAL_ERROR` にします。該当は 5 か所です。

| 場所 | いつ | 文 |
| --- | --- | --- |
| `acroform-read.ts` の `unknownFieldError`（`fill_form` から） | `fields` の名前がフォームに無い | `Form field "…" not found. Available fields: …` |
| 同じ関数（`acroform-tag.ts` 76 行、`tag_form_fields` から） | `labels` の名前がフォームに無い | 同じ |
| `acroform-write.ts` の `typeError` | 値の型がフィールドの種類に合わない | `… is a checkbox field and expects a boolean, got "maybe"` |
| `acroform-write.ts` 93・123 行 | 選択肢に無い値（dropdown・optionlist・radio） | `… has no option "…". Available options: …` |
| `acroform-write.ts` 132 行 | 値を入れられない種類（署名・押しボタンなど） | `… is a signature field and cannot be filled by fill_form.` |

#51 の「ほかの入力の誤りが `INTERNAL_ERROR` になっていないか」への答えは、「5 か所とも `INTERNAL_ERROR` になる」です（コードを読んだ結果で、応答は測っていません）。

同じ `fill_form` でも、`fields` が空のとき・フォームが無い文書のときは、すでに `INVALID_ARGUMENT` です（`edit-form.ts` の `invalidArg`）。

## What Changes

- 上の 5 か所を `INVALID_ARGUMENT`（`retryable: true`）にする。
- `detail` に、理由（`reason`）、渡された名前（`field`）、使える名前（`availableFields`）か選択肢（`availableOptions`）、その数（`count`）を書く。

### 変わる振る舞い

- 5 か所の `code`（`INTERNAL_ERROR` → `INVALID_ARGUMENT`）と `retryable`（`false` → `true`）。
- 5 か所の応答に `detail` が付く。
- `detail.reason` の値が 4 つ増える（`UNKNOWN_FIELD`・`VALUE_TYPE_MISMATCH`・`UNKNOWN_OPTION`・`FIELD_NOT_FILLABLE`）。

### 変わらない振る舞い

- `error` の文（使える名前・選択肢を挙げる文はそのまま）。
- 成功の応答。`tools/list`。出力のファイルを作らないこと。
- `fields` が空・フォームが無い・XFA のフォームのときの応答。

### 対象外

- フォームのフィールド名と値を、エラーを起こさずに読む手段（pdf-reader-mcp#83 の `inspect_form`）。評価では、エージェントがフィールドの名前を知るために、このエラーをわざと起こしました。この変更の後は `detail.availableFields` から読めますが、それは読む手段の代わりではありません。
- `next_actions`。使える名前が複数あるとき、どれを勧めるかをサーバーは決められないので、足しません。

## Capabilities

- `common-errors`（ADDED: 008）

`fill_form`・`tag_form_fields` の capability は `openspec/specs/` にまだありません。この変更はエラーの返し方だけなので、初版は起こさず、`common-errors` に置きました（006・007 と同じ置き方）。

## 人が判断すること

1. **`detail` の項目名。** 案は `field`・`availableFields`（`{ name, kind }`）・`availableOptions`・`count` です。#51 の例は `{ name, type }` でしたが、`fill_form` の成功の応答（`FormFieldInfo`）が `kind` を使っているので、それに合わせました。writer の `detail` のほかの項目（`inputDirs`・`configPath`）と同じ camelCase です。
2. **値を入れられない種類（署名・押しボタン）を `INVALID_ARGUMENT` にするか。** 案は `INVALID_ARGUMENT` + `FIELD_NOT_FILLABLE` です。「その名前を `fields` から外せば通る」ので引数の誤り、という読み方です。「この server が扱わない PDF の機能」と読んで `UNSUPPORTED_PDF_FEATURE`（XFA と同じ）にする案もあります。
3. **配列の上限。** 案は最初の 1,000 件 + `count`（`FONT_REQUIRED` の `characters` と同じ数。SPEC-WRITER-COMMON-ERRORS-007）。フィールドが数千ある文書で、応答が大きくなりすぎないためです。値は決めていただく必要があります。
4. **`tag_form_fields` も一緒に直すこと。** #51 は `fill_form` だけを挙げています。同じ関数を使っているので入れました。
5. **版。** 案は 0.35.2 か 0.36.0。`code` が変わるので、`INTERNAL_ERROR` で分岐している受け側には見え方が変わります（pdf-publish の `references/error-codes.md` に、この場合の記述があるかは見ていません）。

## 確かめていないこと

- 5 か所の応答を、0.35.1 を起動して測っていません。#51 が測ったのは 1 か所目だけ（0.31.1）で、残りはコードを読んだ結果です。
- 署名フィールドを持つ検体が、受入テストの検体として `tests/` にあるか。
- pdf-publish（Skill）のフォーム入力の手順が、このエラーをどう読んでいるか。
