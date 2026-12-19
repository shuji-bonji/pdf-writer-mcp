# 記録: ensure-pdfa-4f-and-added

- 版: 実装の時点で pdf-writer-mcp 0.37.1（main `1bbeb32`）。OpenSpec 1.14.1。版は proposal の案どおり minor（リリース時に決める）
- きっかけ: #48。仕様 PR は #72（2026-12-19 承認・マージ）
- 人が判断した箇所（2026-12-19、#72 の承認）: 添付の無い入力への `pdfa-4f` は案 B（宣言は書き、`declarationRisks` に出す）。`code` は `NO_EMBEDDED_FILE`。根拠は veraPDF の規則 `ISO 19005-4:2020 6.9-5` の実測。版は minor の案
- 受入テスト: `tests/ensure-pdfa-4f-and-added.test.ts`（7 件。spec の Scenario 5 つと、同じ `pdfa-3b` を 2 回かける・`pdfa-4f` を `pdfa-4` に書き換える の 2 つ）
- 実装を外して（`src/` を main に戻して）受入テストが落ちることを確かめた: 7 件のうち 3 件（添付なしの pdfa-4f、pdfa-4 を 2 回、pdfa-3b を 2 回）が落ちる。残る 4 件（出さない側と、値が変わるときは挙げる側）は元の実装でも同じ結果になる
- 再現（#48 の手順）: `create_text_pdf`（`pdfVersion: "2.0"`）→ `ensure_pdfa` を、npm の 0.37.1 とこのブランチの dist で回した
  - `pdfa-4f`: 0.37.1 は `declarationRisks` が `FONT_NOT_EMBEDDED` だけ。このブランチは `NO_EMBEDDED_FILE`（`ISO 19005-4:2020 6.9-5`）が加わる
  - `pdfa-4` の出力にもう一度 `pdfa-4`: 0.37.1 は `addedRequirements` に `XMP pdfaid (part 4, rev 2020)` と `removed the Info dictionary (PDF/A-4 6.1.3-4)`。このブランチは `[]`
- 実装: `readXmpDeclarations`（`pdfa-cos.ts`）に `pdfaRev` を足した。応答の `previousDeclaration` の形は変えないため、`pdfa` には入れず別の項目にした。Info の有無は開いた時点で読む（保存の手前で `/ModDate` のために Info が作られ、PDF/A-4 の段で外されるので、`stripInfoForPdfa4` の戻り値だけでは入力にあったかを区別できない）。添付の有無は `attachment-cos.ts` の `listEmbeddedFiles` で数える
- 未実施（tasks.md の 4.2）: veraPDF で、添付を足した `pdfa-4f` の出力が通るかを測ること。クラウドの環境に veraPDF が無い
- 仕様と実装のずれ: 無し。添付の有無は `listEmbeddedFiles` が返す項目の数で判定する（名前の木が壊れている文書での振る舞いは確かめていない）
