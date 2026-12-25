# Tasks

## 1. 仕様

- [x] 1.1 ADDED pdfua2 009（PDF/UA-2 の文書への添付で description が無いときの警告）
- [ ] 1.2 ISO 14289-2 の該当の条文を pdf-spec-mcp で確かめ、提案に書き足す（未実施。クラウドに仕様書が無い。record.md に書いた）
- [x] 1.3 承認のコミット（`approved`・`pr`）

## 2. 実装

- [x] 2.1 `src/services/edit-attach.ts`: 文書の宣言（`pdfuaid:part` が 2）を読み、`description` が無いか空なら警告を足す
- [x] 2.2 受入テスト（009 の Scenario 3 つ）。修正前のコードで落ちることを確かめる
- [x] 2.3 veraPDF で、警告どおりに `description` を渡した出力が `pdfua-2` を通ることを確かめる
- [x] 2.4 ツールの説明文、README（英語・日本語）、CHANGELOG（[Unreleased]）

## 3. 取り込み

- [x] 3.1 承認の後に `openspec archive pdfua2-attachment-description`
