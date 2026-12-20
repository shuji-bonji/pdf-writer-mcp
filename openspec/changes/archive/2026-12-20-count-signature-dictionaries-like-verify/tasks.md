## 1. 仕様

- [x] 1.1 人が proposal.md に `approved` と `pr` を書く

## 2. 実装

- [x] 2.1 `src/services/signature-scan.ts`: `countSignatureFields` を、相互参照の項目ごとに先頭の辞書を字句として読み、`/ByteRange` と `/Contents` を持つ辞書だけを読む形に置き換える（verify の `dictsWithKeys` と同じ）
- [x] 2.2 `src/services/edit-open.ts`: 回復読みの後の相互参照で数える順（writer#82）を保つ
- [x] 2.3 テストと `src/` の仕様 ID を 011 から 018 に書き換える
- [x] 2.4 018 の Scenario のテスト: どのフィールドからも辿れない署名辞書（`found` 2）、`/AcroForm` の無い文書のページ上の署名フィールド（`found` 1）、鎖が切れた文書（`found` 2）
- [x] 2.5 CHANGELOG `## [Unreleased]`（0.39.0 の「verify もフィールドに属さない辞書を署名として扱わない」の訂正を含む）、README EN/JA

## 3. 確かめる

- [x] 3.1 実装を元に戻して、2.4 のテストが落ちることを確かめる
- [ ] 3.2（クラウドで dss・t01-pass-a・t01-fail-a は確認済み。selfmade は Mac。record.md）`6-1-12-t01-pass-a.pdf`・`dss-pades-5sigs-doctimestamp.pdf`・`selfmade-pades-lta.pdf` で、writer の `found` が verify 0.41.0 の署名の数と同じであることを確かめる（Mac）
- [x] 3.3 大きな署名付きの検体で、`preserveSignatures: true` の最大の常駐メモリーが 0.39.0 から大きく増えないことを確かめる
- [x] 3.4 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 3.5 `openspec archive count-signature-dictionaries-like-verify --yes`
