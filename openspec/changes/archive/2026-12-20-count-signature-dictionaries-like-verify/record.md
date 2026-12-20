# 記録: count-signature-dictionaries-like-verify

- 版: 提案の時点で pdf-writer-mcp 0.39.1。minor の案（0.40.0。`SIGNED_PDF` で断る文書が増える）
- きっかけ: 2026-12-20 の本人の Mac での実物の検体の確認（range-read-incremental の tasks 4.2）。`6-1-12-t01-pass-a.pdf` で writer 0.39.0 は 0、verify 0.41.0 は `Signature2` を報告した
- 人が判断した箇所: 2026-12-20 10:1x JST、本人が「`/AcroForm` を持たない文書の署名も verify に合わせて数える」と回答し、決定のカードで「verify と同じ規則で数える」（フィールドに属さない辞書も数える）を選んだ。仕様 PR #83 は本人が承認・マージした
- 仕様の形: 011 を MODIFIED にせず、REMOVED 011・ADDED 018 にした。011 の Scenario「どのフィールドからも辿れない署名辞書は数えない」の結果が逆になり、MODIFIED は既存の Scenario を消せない（`openspec validate --strict`）。同じ ID の REMOVED と ADDED は `spec-ids check` が採番の衝突として止める
- 実装: `src/services/signature-scan.ts` の `countSignatureFields` を `countSignatureDictionaries` に置き換えた。相互参照の項目を位置の順に、先頭の辞書だけを字句として読み（verify の `dictsWithKeys` と同じ）、`/ByteRange` と `/Contents` を持つものだけを `getObject` で読む
- 受入テスト: `tests/byte-range-fit.test.ts` の 018（どのフィールドからも辿れない署名辞書も数える＝2、`/AcroForm` の無い文書のページ上の署名フィールド＝1）、`tests/edit-open.test.ts` の鎖が切れた文書（2）。main の実装に戻すと前の 2 件が落ちる（鎖の件は writer#82 で main に入っているので main でも通る）
- 実物の検体（クラウド、`dist` の `openForEdit`）: `dss-pades-5sigs-doctimestamp.pdf` は 6（全部 fits）、`6-1-12-t01-pass-a.pdf` は 1（doesNotFit 1。`preserveSignatures` は 016 で断る＝0.38.0 と同じ）、`6-1-12-t01-fail-a.pdf` は 0。verify 0.41.0 の署名の数（6・1・0）と同じ
- メモリー（199,231,065 バイトの署名付きの検体、`preserveSignatures: true` の `set_metadata`）: 99〜103 MiB・0.16〜0.20 秒（0.39.0 は 103〜106 MiB）。出力のバイト列は 0.39.0 と同じ
- 実物の検体（2026-12-20 10:4x JST 本人の Mac。このブランチをビルドした `dist/index.js` を pdf-agent-stack の作業用の `check-pades.mjs` の `WRITER_NEW` に渡し、npm の writer 0.38.0・verify 0.41.0 と比べた）: 9 検体すべてで、フラグ無しの `detail.byteRanges` が 0.38.0 と同じ、writer の `found` が verify の署名の数と同じ（dss 6・selfmade 2・sig-x509 1・t01-fail 0・t01-pass 1・t02 の 4 つは 1）。`preserveSignatures: true` の編集は 4 検体で通り、元の署名の判定は前後で同じ。断られたのは t01-pass-a（016、どの配列も合わない）と t02 の 4 つ（DocMDP の P=2）で、どちらも正しい
- 確かめていないこと: 無し
- 仕様と実装のずれ: 無し
