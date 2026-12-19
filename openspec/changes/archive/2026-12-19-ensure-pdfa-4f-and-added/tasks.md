## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜4

## 2. 受入テストを先に書く

- [x] 2.1 添付の無い文書に `pdfa-4f` をかけ、`declarationRisks` に `NO_EMBEDDED_FILE`・`ISO 19005-4:2020 6.9-5` が入ることを確かめる（今は落ちる）
- [x] 2.2 `attach_file` で添付を足した文書に `pdfa-4f` をかけると `NO_EMBEDDED_FILE` が出ず、`pdfa-4` では添付が無くても出ないことを確かめる
- [x] 2.3 `ensure_pdfa`（`pdfa-4`）の出力にもう一度 `pdfa-4` をかけ、`addedRequirements` に pdfaid と Info 辞書が無いことを確かめる（今は落ちる）
- [x] 2.4 `pdfa-3b` の出力に `pdfa-4` をかけると、pdfaid が `addedRequirements` に入ることを確かめる（値が変わるので「足した」に当たる）

## 3. 実装

- [x] 3.1 `edit-ensure-pdfa.ts`: カタログの `/Names /EmbeddedFiles` を読み、`declarationRisks` に足す
- [x] 3.2 `declarePdfa` の結果と `stripInfoForPdfa4` が、入力にすでにあった・無かったときに `addedRequirements` に積まないようにする
- [x] 3.3 README（英・日）の `declarationRisks` の説明、CHANGELOG
- [x] 3.4 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npm test`（フォントあり・なし）、`openspec validate --all`、`spec-ids check`
- [ ] 4.2 手元で veraPDF にかけ、添付を足した `pdfa-4f` の出力が通るかを測る（#48 の「確かめていないこと」）
