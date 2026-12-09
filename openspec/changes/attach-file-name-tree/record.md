# record: attach-file-name-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.32.0 → 0.33.0（案）/ normativepdf 0.11.0 → 0.12.0 / Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | 構想 33（normativepdf ADR-0011 の決定 6 の 1 段目）。normativepdf 0.12.0（#13）で、名前の木の鍵の順の比べ方を渡せるようになった |
| PR の切り方 | 未定（案は 1 本。`feat/attach-file-name-tree`） |
| 人が判断した箇所 | 未（提案の 8 点） |
| 仕様の確認 | この提案のために読み直した節は無い。§7.9.6・§7.7.4 Table 32 は 2026-12-09、§7.9.2.2.1 は 2026-12-10、§6.3.2.1 は 2026-12-07 に pdf-spec-mcp で読んだ |
| 提案の前の測定 | pdf-writer-mcp 0.32.0（npm の公開版）。`invoice.xml` を添付した PDF の `/EmbeddedFiles` を pikepdf 10.16.0 で「根 `/Kids` → 葉 1 つ」に組み直した検体に、`zzz.xml` を添付: 成功を返し、根は `/Kids` と `/Names` の両方を持つ。pikepdf の `key in NameTree` は `invoice.xml` が False、`zzz.xml` が True。結果の `attachments` は `["zzz.xml"]`。`qpdf --check` は終了コード 0。normativepdf 0.12.0 の `readNameTree` は `kids-and-entries`・`ranges-overlap` を記録。同じ検体に `invoice.xml` を添付: 成功を返し、鍵 `invoice.xml` が 2 つ |
| 測れなかったもの | Isartor test suite manual.pdf（実物の `/Kids` の形）への `attach_file` は、別の理由（`object streams require a cross-reference stream …`）で `INVALID_PDF` になり、名前の木まで進まなかった。この理由は調べていない |
| 仕様と実装のずれ | 未 |
| 受入テスト | 未 |
| 実装後に仕様を読み返した回数 | 未 |
