# record: rewrite-xref-form

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.33.0 → 0.33.1（案）/ normativepdf 0.12.0 / Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-11 |
| きっかけ | #54。#53（`attach_file` の名前の木）の受入で、Isartor test suite manual.pdf への `attach_file` が、名前の木より後の段階で `INVALID_PDF` になった |
| PR の切り方 | 1 本（`fix/hybrid-reference-rewrite`）。提案 → 承認 → 受入テスト → 実装 → archive |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で §7.5.8.4・§7.5.7 の全文、§7.5.8.1・§7.5.2 の要求の一覧を読んだ。ISO 19005 はコーパスに無く、引けなかった |
| 提案の前の測定 | (1) main `f57d66a` の dist で、4 つの検体 × 全体を書き直す 9 ツール・ページを写す 3 ツール・増分更新。最後の節がテーブルで圧縮オブジェクトを持つ 2 つの検体（`hybrid`・`mixed`）は、全体を書き直す 9 ツールがすべて `INVALID_PDF`。(2) `readSourceForm` を変えた dist（コミットしていない）で、同じ 2 つの検体の 9 ツールが成功し、`qpdf --check` は終了コード 0。`stream`・`table` の出力の形とバイト数は同じ。`npm test` は 565 passed・56 skipped で同じ。(3) veraPDF 1.30.0 の `pdfa-1b`: 入力 10 規則、テーブルで ObjStm なし 9 規則（6.1.4-3 が通る）、ストリーム + ObjStm 10 規則 |
| 測り方の誤り | 最初の測定で、`add_annotation` の `rect` を配列で渡して `INVALID_ARGUMENT` になり、測れていなかった。オブジェクトの形で渡し直して、main の dist で `INVALID_PDF`、変えた dist で成功を確かめた |
| 測っていないもの | `fill_form`・`flatten_form`・`tag_form_fields`（フォームを持つこの形の検体が無い）。コーパスでの件数の測り直し（#54 の本文の 1 件を引いた）。Acrobat などのビューアでの表示 |
| 人が判断した箇所 | （承認の後に書く） |
