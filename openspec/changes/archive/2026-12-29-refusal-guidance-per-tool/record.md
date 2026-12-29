# Record

- 見つけた経緯: 公開版 0.44.x の試用（2026-12-27〜29 JST）。#102 と #103 の 5
- 本人の承認: 804e870（2026-12-29 JST）。「人が判断すること」の 3 点はおすすめの案のまま
- 実装: `src/errors.ts` の `signedGuidanceFor` が、`preserveSignatures` を引数に持たないツールの `SIGNED_PDF` から `retry_with_preserveSignatures` を外し、`hint` に対応ツールの名前を書く（`src/server.ts` の catch で、呼ばれたツールの名前を渡す）。`src/services/edit-open.ts` の `encryptedError` は、`P` のビット 4 が 0 の文書の `hint` に復号の例を書かない
- 027 の条件: ビット 4 だけを見る。ビット 4 が 0 でビット 11 が 1 の文書への `rotate_pages` には、復号を案内しない（proposal の 3）
- 条文: Table 22 のビットの意味は、2026-12-25 に Mac の pdf-spec-mcp 0.15.0 で確かめた結果を使っている。今回は読み直していない
- 確認: 受入テスト 5 件（tests/encrypted-incremental-update.test.ts の 026 の 3 件・027 の 2 件）のうち 3 件は修正前の `src` で落ち、修正後に 5 件とも通った。落ちない 2 件は「今までどおり」の Scenario。026 の 2 つ目は、`allowBreakingSignatures` を引数に持つ 16 ツールに同じ署名つきの文書を渡して確かめている（`merge_pdfs` は `inputPaths` を取るので、この Scenario の呼び出しには入れていない。直し方はツール名で決まるので同じ扱いになる）。`npm test` はフォント無しで 738 件、フォント付きで 796 件が通過
