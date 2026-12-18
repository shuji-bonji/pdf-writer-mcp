## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 4 点と版は 2026-12-18 に決定済み
- [x] 1.2 検体をそろえる — 名指しの検体はこのリポジトリに無いので、同じ形を `tests/byte-range-fit.test.ts` で組んだ（record.md）（`enc-signed-modify-allowed.pdf`・`sig-x509-rsa-sha1.pdf`・`6-1-12-t01-pass-a.pdf`、`selfmade-pades-lta.pdf` を書き直したもの、そこに署名を 1 本足したもの、`/ByteRange` の語だけを持つもの）

## 2. 受入テストを先に書く

- [x] 2.1 SPEC-WRITER-COMMON-ERRORS-005（足した Scenario）・011〜016 の Scenario をテストにし、describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる
- [x] 2.2 期待値を仕様 ID のために変えない

## 3. 実装

- [x] 3.1 `src/services/signature-scan.ts` に、`/ByteRange` を配列として読み、`/SubFilter` を読み、4 つの数を返す関数を足す（`containsSignature` は呼び出し元を移した後に外す）
- [x] 3.2 `src/services/edit-open.ts` の `encryptedError` と `SIGNED_PDF` の分岐、`preserveSignatures` の拒否
- [x] 3.3 成功の応答の `warnings`（`preserveSignatures`・`allowBreakingSignatures`）
- [x] 3.4 文: `src/errors.ts` の `retry_with_preserveSignatures` の `reason`、`src/tools/definitions.ts` の説明文 6 か所、`src/utils/validation.ts` の引数の説明、`instructions`、README（英・日）、CHANGELOG
- [x] 3.5 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1（未。公開できる実署名の検体が手元に無い。record.md）#45 の再現の手順を、公開できる検体で回し、手順 4 が断られることを確かめる
- [x] 4.2 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.3 `openspec archive byte-range-fit --yes`
