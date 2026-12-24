## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）
- [ ] 1.2 normativepdf 0.16.0 が npm に公開されている

## 2. 受入テストを先に書く

- [ ] 2.1 COMMON-ERRORS-022〜025、INCREMENTAL-UPDATE-006・007 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる
- [ ] 2.2 004・005 の受入テストから ID を外し、022・023 に書き直す

## 3. 実装

- [ ] 3.1 `normativepdf` を 0.16.0 に上げる
- [ ] 3.2 `edit-open.ts`: 暗号化文書の入口（増分で書けるか・`P`・`Perms`・鎖）
- [ ] 3.3 `errors.ts`: `ENCRYPTION_PERMISSION_DENIED`、`detail.encryption`
- [ ] 3.4 8 ツールの入口に、要るビットを渡す
- [ ] 3.5 `incremental-append.ts`: `random` を渡す
- [ ] 3.6 説明文、README（英・日）、CHANGELOG の `## [Unreleased]`
- [ ] 3.7 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 既存のテストがすべて通る（`TEST_FONT_PATH` あり・なしの両方）
- [ ] 4.2 pyHanko の検体に 8 ツールを当て、`qpdf --check`・`qpdf --decrypt`・`pdfsig`・`verify_signatures` を足す前後で比べる。結果を record.md に書く
- [ ] 4.3 `npx openspec validate --all --strict && npx spec-ids check` が通る
- [ ] 4.4 `openspec archive encrypted-incremental-update --yes`
