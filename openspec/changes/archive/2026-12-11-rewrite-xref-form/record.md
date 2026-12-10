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
| 人が判断した箇所 | 2026-12-11。1（出力の形）は A 案（相互参照テーブルで、オブジェクトストリームなし）と、言葉で決まった。2〜6（warnings で伝えない・capability は `rewrite-xref-form`・`hint` の出し分けは入れない・版は 0.33.1・PR は 1 本）は、提案の案のまま承認された（承認の commit `c279bc8`。個別の発言は 1 だけ） |
| 受入テスト | `tests/rewrite-xref-form.test.ts`（7 件。001 が 2 件、002 が 3 件、検体が狙った形であることを確かめる 2 件）と `tests/helpers/xref-forms.ts`。実装の前は、002 の 3 件が `object streams require a cross-reference stream …` の `INVALID_PDF` で落ち、ほかの 4 件は通った |
| 検体の誤り | 手で組んだハイブリッド参照の検体は、最初、ページに `/Resources` が無く、002 の 2 件が狙った理由ではなく `R-7.7.3.4-2`（ページツリーの検査）で落ちていた。落ちた理由の文を読んで気づき、`/Resources << >>` を足した。足した後は 3 件とも狙った理由で落ちた。組んだ 2 つの検体は `qpdf --check` が終了コード 0 |
| 実装 | `src/services/edit-open.ts` の `readSourceForm` と `SourceForm` の注記だけ。`saveOpened`・`ensure_pdfa` の保存・増分更新は、同じ `form` を読むので変えていない |
| 実装を逆にした確認 | (a) 元の決め方（圧縮オブジェクトがあれば `true`）: 002 の 3 件が落ちる（実装の前と同じ）。(b) オブジェクトストリームを常に使わない: 001「相互参照ストリームとオブジェクトストリームの入力は、同じ形で書く」が落ちる。(c) 常に相互参照ストリームで書く: 001 のテーブルの 1 件と 002 の 3 件が落ちる |
| テストの件数 | フォントなし 565 passed・56 skipped → 572 passed・56 skipped。フォントあり 627 passed・1 skipped。Node 20.20.2 でも 572 passed・56 skipped |
| 実物での確認 | Isartor test suite manual.pdf（`hybrid`）と、手で組んだ `mixed` で、全体を書き直す 9 ツール（`set_metadata`・`rotate_pages`・`add_bookmarks`・`add_annotation`・`attach_file`・`add_watermark`・`stamp_page_numbers`・`ensure_tagged`・`ensure_pdfa`）がすべて成功。18 の出力は `qpdf --check` が終了コード 0、相互参照テーブルで、`/Type /XRef`・`/Type /ObjStm`・`/XRefStm` が無い。`hybrid` の 9 つの出力は pikepdf 10.16.0 で 20 ページ。`set_metadata` の Info の `Title` は `T`、`rotate_pages` の 1 ページ目の `/Rotate` は 90、`attach_file` の名前の木から `Press Quality.joboptions`・`zzz.xml` が引ける |
| 0.33.0 との A/B | npm から別のフォルダーに入れた 0.33.0 と、`SOURCE_DATE_EPOCH=1700000000` で比べた。`stream`・`table` の 2 つの検体 × 12 の呼び出し（全体を書き直す 9 ツール・`extract_pages`・`merge_pdfs`・`set_metadata` + `preserveSignatures`）の 24 の出力は、バイト列まで同じ。0.33.0 で成功する呼び出しは、`hybrid` が 4 つ（ページを写す 3 つと増分更新）、`mixed` が 3 つで、この変更の後も成功する |
| CI の一覧 | check:engines・check・typecheck・test（フォントなし・あり）・build・check:public-types と、Node 20 での test が、`&&` でつないで終了コード 0 |
| 仕様と実装のずれ | なし |
