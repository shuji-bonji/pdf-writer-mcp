## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜5
- [x] 1.2 0.35.1 を起動して、5 か所の今の応答を測る（提案の表と合うこと）

## 2. 受入テストを先に書く

- [x] 2.1 署名フィールドを持つ検体を用意する（無ければ作る）
- [x] 2.2 SPEC-WRITER-COMMON-ERRORS-008 の 5 件を書き、落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/errors.ts` の `ErrorDetail` に `field`・`availableFields`・`availableOptions` と `reason` の 4 つの値
- [x] 3.2 `acroform-read.ts` の `unknownFieldError`、`acroform-write.ts` の `typeError` と 3 か所の `throw`
- [x] 3.3 README（英・日）のエラーの表、CHANGELOG
- [x] 3.4 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `tools/list` が変わらないこと
- [x] 4.2 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
- [x] 4.3 `openspec archive form-argument-errors --yes`（実装の PR で）
