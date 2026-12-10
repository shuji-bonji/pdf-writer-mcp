# record: attach-file-name-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.32.0 → 0.33.0（案）/ normativepdf 0.11.0 → 0.12.0 / Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | 構想 33（normativepdf ADR-0011 の決定 6 の 1 段目）。normativepdf 0.12.0（#13）で、名前の木の鍵の順の比べ方を渡せるようになった |
| PR の切り方 | 1 本（#53、`feat/attach-file-name-tree`）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | 提案の 8 点を、proposal.md のとおり承認（2026-12-10、commit `9455527`） |
| 仕様の確認 | この提案のために読み直した節は無い。§7.9.6・§7.7.4 Table 32 は 2026-12-09、§7.9.2.2.1 は 2026-12-10、§6.3.2.1 は 2026-12-07 に pdf-spec-mcp で読んだ |
| 提案の前の測定 | pdf-writer-mcp 0.32.0（npm の公開版）。`invoice.xml` を添付した PDF の `/EmbeddedFiles` を pikepdf 10.16.0 で「根 `/Kids` → 葉 1 つ」に組み直した検体に、`zzz.xml` を添付: 成功を返し、根は `/Kids` と `/Names` の両方を持つ。pikepdf の `key in NameTree` は `invoice.xml` が False、`zzz.xml` が True。結果の `attachments` は `["zzz.xml"]`。`qpdf --check` は終了コード 0。normativepdf 0.12.0 の `readNameTree` は `kids-and-entries`・`ranges-overlap` を記録。同じ検体に `invoice.xml` を添付: 成功を返し、鍵 `invoice.xml` が 2 つ |
| 受入テスト | 変更の前は 608 件（`TEST_FONT_PATH` なし: 552 passed・56 skipped。あり: 607 passed・1 skipped）。`tests/attach-file-name-tree.test.ts` に 13 件足して 621 件（なし: 565 passed・56 skipped。あり: 620 passed・1 skipped）。仕様の Scenario 9 つに、根が直接の辞書の場合・`/Limits` の下限が直る場合・BMP の外の文字・`/Names` が間接オブジェクトの場合の 4 件を加えた。**実装の前（0.32.0 の src）は、最初に書いた 12 件のうち 7 件が落ち、5 件が通った。** 落ちた 7 件: 001 の `/Kids` の形 3 件、002 の BMP の外の文字、003 の葉にある同じ名前、004 の 2 件。通った 5 件: 001 の木が無い文書、002 の 2 件、003 の符号化だけが違う名前、004 の空の辞書（どれも 0.32.0 でも成り立つ振る舞い）。通った 5 件は、実装を逆にして落ちることを確かめた。13 件目（`/Names` が間接）は、実装を逆にした確認で落ちない所が見つかったので後から足した |
| 実装を逆にした確認 | 10 か所。8 か所はテストが落ちた: バイト列の順にする（3 件）、空の根も断る（1 件）、同名の確認を外す（3 件）、返った根を書かない（20 件）、`edit.objects` を書かない（3 件）、一覧を 1 件で切る（5 件）、`/Names` が参照でも catalog に書く（1 件。テストを足した後）。**2 か所は単独では落ちない**: 書く前の確認（`refusedKinds`）を外しても、`insertIntoNameTree` が `NameTreeError` を投げ、それを同じエラーに直すので結果が同じ。逆に、`NameTreeError` を直す所を外しても、書く前の確認が先に断る。両方を外すと 2 件が落ちる。同じ判定が 2 か所にあるのは、ファイル指定辞書を割り当てる前に断るためと、normativepdf の判定が変わったときに取りこぼさないため |
| 仕様と実装のずれ | (1) tasks 3.2 の新しいファイル（`embedded-files.ts`）は作らず、`attachment-cos.ts` の中に書いた。(2) 実装の途中の誤り 1 件: 使われない分岐（根が参照のときに `edit.root` を書く）を消す編集が失敗していたのに気づかず、その状態で「実装を逆にした確認」を 1 回回した。「返った根を書かない」が落ちないように見えたことで気づき、消し直してから 10 か所を回し直した。(3) 仕様に書いていない振る舞い 2 件。同じ名前の確認は、木の記録の確認より後に行う（条文に合わない木で、同じ名前を添付しようとすると `INVALID_PDF` が返る）。`/EmbeddedFiles` が辞書でない値（参照先が無いなど）のときは、木が無いものとして新しく書く |
| 0.32.0 との A/B | `SOURCE_DATE_EPOCH=1765000000`、0.32.0 の公開版の dist とこの変更の dist。ASCII の名前を 1・2・3 つ添付: 3 つともバイト列が同じ。`invoice.xml`・`2026請求書.pdf`・`aaa.xml`: 1 つ目は同じ、2 つ目と 3 つ目は 15 バイト大きい（鍵が 16 進文字列からリテラル文字列に変わった。`qpdf --qdf --static-id` で正規化すると同じ）。0.32.0 が書いた符号化の混ざった PDF に `q.xml`: 同じ。`/Kids` の形の検体: 0.32.0 は根に `/Names`、この変更は葉に足す。葉にある同じ名前: 0.32.0 は成功、この変更は `INVALID_ARGUMENT`。0.32.0 が書いた根が両方を持つ PDF: 0.32.0 は成功、この変更は `INVALID_PDF`（`NAME_TREE`、`kids-and-entries`・`ranges-overlap`） |
| 独立した実装での確認 | pikepdf 10.16.0 / qpdf 11.9.0。この変更の出力 9 件（ASCII 3、符号化の混ざった 3、`/Kids` の形、`/Kids` の形の増分更新、0.32.0 が書いた混ざった木への追加）で、木のすべての鍵が `key in NameTree` で True、`qpdf --check` は終了コード 0 |
| コーパス | normativepdf のコーパス 2,914 件のうち `/EmbeddedFiles` を持つのは 54 件。根が `/Names` 47、空の辞書 6、`/Kids` 1（Isartor test suite manual.pdf）。Isartor の検体に `preserveSignatures: true` で `invoice.xml` を添付: 成功し、葉は `Press Quality.joboptions`・`invoice.xml`、根は `/Kids` だけ、pikepdf は 2 つとも True、`qpdf --check` は終了コード 0 |
| 測れなかったもの | Isartor の検体への、`preserveSignatures` なしの添付。`Cannot rewrite … object streams require a cross-reference stream to address them (§7.5.7 NOTE 3); pass xref: "stream"` で `INVALID_PDF` になる（0.32.0 でも同じ。名前の木より後の、出力を書く段階の断りで、この変更とは別の件）。PDFium・Acrobat・pdf.js での読み |
| CI の一覧 | typecheck（`tsc --noEmit`）・test（両方のモード）・biome check（info 1 件は main に前からある）・build・`openspec validate --all`・`spec-ids check` |
| 実装後に仕様を読み返した回数 | 1 回（差分の specs/attach-file/spec.md。直した所は無い） |
