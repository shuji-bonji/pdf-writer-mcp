# Tasks

## 1. 仕様

- [x] 1.1 MODIFIED common-errors 013、ADDED 026・027
- [ ] 1.2 承認のコミット（`approved`・`pr`）

## 2. 実装

- [ ] 2.1 `SIGNED_PDF` の `next_actions` と `hint` を、呼ばれたツールが `preserveSignatures` を引数に持つかで分ける
- [ ] 2.2 `ENCRYPTED_PDF` の `hint` の復号の例を、`P` のビット 4 が 1 のときだけにする
- [ ] 2.3 受入テスト（026・027 の Scenario）。修正前のコードで落ちることを確かめる
- [ ] 2.4 CHANGELOG（[Unreleased]）

## 3. 取り込み

- [ ] 3.1 承認の後に `openspec archive refusal-guidance-per-tool`
