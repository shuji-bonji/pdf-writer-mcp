# record: struct-parent-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.31.1 → 0.32.0（案）/ normativepdf 0.10.2 → 0.11.0 / Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | #41（親ツリーが `/Kids` の形の文書で、`add_annotation` などがすでにある項目を消す）。normativepdf の ADR-0011 の決定 6 の 1 段目の、pdf-writer-mcp の側 |
| PR の切り方 | 未定（案は 1 本。`fix/struct-parent-tree`） |
| 人が判断した箇所 | 未（proposal.md の「人が判断すること」7 点）。提案の前の判断（2026-12-10）: 名前の木（`attach_file`）はこの変更に入れず、normativepdf に鍵の比べ方を渡す引数を足した後に行う |
| 仕様の確認 | 新しく読んだ節は無い。§7.9.6・§7.9.7・§14.7.5.4・§14.7.2 Table 354 は 2026-12-09 に normativepdf の変更で読んだ。§14.7.5.3 Table 358 と §12.3.2.3 は読み直していない（tasks 2.1） |
| 提案の前の測定 | normativepdf 0.11.0 の公開版（npm から入れたもの）で、S1000D Issue 4.2 に `addToParentTree` を当てて保存: 項目 12,895 → 12,896、節 429、`/ParentTreeNextKey` 13326 → 13327、書き換え 3 オブジェクト。pikepdf 10.16.0 が同じ数を返し、`qpdf --check` は何も報告しない |
| 測っていないもの | `struct-detach.ts` が `/Kids` の形で何も外さないこと、`/ParentTreeNextKey` が無く `/Kids` の形のときに鍵 0 を使うこと（どちらもコードを読んだだけ）。`/ParentTreeNextKey` が最大の鍵以下の文書での今の出力 |
| 仕様と実装のずれ | 未 |
| 受入テスト | 未 |
| 実装後に仕様を読み返した回数 | 未 |
