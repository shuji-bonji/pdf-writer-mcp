# Record

- 見つけた経緯: #101 は Grok Build の試用（所見 G-11）。#110 は、この提案の確認のために PDF/A の変種を veraPDF に掛けていて見つけた
- 本人の決定と承認: 認証署名つきでも `/ModDate` と XMP を両方進める（2026-12-29 20:59 JST、カード）。「`xmp:ModifyDate` の無いものは仕様としてあるべきか」の問い（21:08 JST）を受けて、無ければ足す形に提案を直した。承認は a7bbbad（2026-12-29 JST）。「人が判断すること」の 6 点は提案のまま
- 実装: `src/services/mod-date.ts`（`touchModificationDate`・`withModifyDate`）。出口は `output-edited.ts` の `saveOpened`、`incremental-append.ts` の `appendOpened`、`page-ops-cos.ts` の 2 か所。`set_metadata`・`ensure_pdfa` は自分で同じ時刻の XMP を書くので、出口では値が変わらず、ストリームを書き直さない
- 条文: R-14.3.4-5、Table 349、§12.8.2.2 Table 257 は 2026-12-29 に Mac の pdf-spec-mcp 0.15.0 で確かめた（記録は proposal.md）。ISO 19005 と ISO 16684-1 の原文は読んでいない。PDF/A についての記述は veraPDF 1.28.2 の判定による
- 受入テスト: `tests/modify-date-sync.test.ts` の 14 件（011 が 6、012 が 1、013 が 2、暗号化文書への増分が 1、`withModifyDate` の単体が 4）。出口の 3 ファイルを修正前に戻すと 9 件が落ち、修正後に 14 件とも通った。落ちない 5 件は「XMP の無い文書」（今までどおり）と単体の 4 件
- `npm test`: フォント付きで 810 件通過・7 スキップ、フォント無しで 752 件通過・65 スキップ。`npm run typecheck`・`npm run check`・`openspec validate --all`・`spec-ids check` も通過
- 公開前のビルドを手で動かした結果（2026-12-29 JST、クラウド。道具は共有フォルダーの `trials/2026-12-29/writer-101-docmdp/after-impl/`）
  - 編集ツール 6 種（`set_metadata`・`add_bookmarks`・`stamp_page_numbers`・`add_watermark`・`ensure_tagged`・`ensure_pdfa`）を全体の書き直しと増分の両方で掛け、12 通りとも `/ModDate` と `xmp:ModifyDate` が同じ時刻
  - 署名: pyHanko で署名した承認署名つきの検体に `add_annotation`・`stamp_page_numbers`・`add_bookmarks`、P=3 の認証署名つきの検体に `add_annotation` を増分で掛けた。pdfsig は 4 つとも Signature is Valid。P=3 の検体は pdf-verify-mcp 0.48.1 が violated、pyHanko 0.38.2 が OTHER で、どちらも変更前と同じ（理由は構造木の書き換えで、日時ではない。#106）
  - veraPDF 1.28.2: PDF/A-3b と PDF/A-4 の文書に `add_bookmarks` → 適合（PDF/A-4 は全体の書き直しと増分の両方。変更前は 6.1.3-4 で不適合）。`pdfaid:part` が 1 の検体は、編集の前後で落ちる規則が同じ 3 つ（6.3.2-7・6.3.5-3・6.7.3-7。検体がもともと持つ違反）で、6.7.3-8 は出ない。タグ付きの文書に `stamp_page_numbers` → PDF/UA-1 適合のまま
  - 暗号化: pikepdf で `R` 6 に暗号化した XMP つきの文書（`EncryptMetadata` が true と false）に `stamp_page_numbers` を増分で掛けた。libqpdf（pikepdf の `check`）は指摘なしで、開き直した `/ModDate` と `xmp:ModifyDate` は同じ時刻。足した XMP は、true のとき暗号化され、false のとき平文
- 範囲に入れなかったこと: ページ操作（`extract_pages` など）に PDF/A-4 の文書を渡すと、今までどおり PDF/A の宣言を外して警告し、Info 辞書を書く。出力は PDF/A-4 を名乗らないので 013 の対象ではない
- 確かめていないこと: Acrobat での表示と署名パネル。UTF-16 の XMP パケットは書き換えずに警告する（012 の経路。検体は作っていない）
