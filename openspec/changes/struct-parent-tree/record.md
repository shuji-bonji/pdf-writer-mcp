# record: struct-parent-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.31.1 → 0.32.0（案）/ normativepdf 0.10.2 → 0.11.0 / Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | #41（親ツリーが `/Kids` の形の文書で、`add_annotation` などがすでにある項目を消す）。normativepdf の ADR-0011 の決定 6 の 1 段目の、pdf-writer-mcp の側 |
| PR の切り方 | 1 本（`fix/struct-parent-tree`、PR #52）。提案 → 承認 → 受入テスト → 実装。archive は `pr:` の記入の後 |
| 人が判断した箇所 | proposal.md の「人が判断すること」7 点を、案のとおり承認（2026-12-10）。提案の前の判断（同日）: 名前の木（`attach_file`）はこの変更に入れず、normativepdf に鍵の比べ方を渡す引数を足した後に行う |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で、実装の前に §14.7.5.3 Table 358（OBJR の `/Obj` は「Required; shall be an indirect reference」）と §12.3.2.3（R-12.3.2.3-1〜10）を読み直した。`struct-detach.ts` の冒頭は Table 358 を「§14.7.4.3 Table 324」と書いている（ISO 32000-1 の番号）。この変更では直していない |
| 受入テスト | `tests/struct-parent-tree.test.ts` 17 件（仕様 ID のある 14 件と、ID の無い回帰 3 件）。検体は `tests/helpers/parent-tree.ts` が、`create_text_pdf`（`tagged: true`、標準フォント、ASCII、5 ページ）の親ツリーを組み替えて作る。読み戻しは pdf-lib |
| 実装の前のテスト | 最初に書いた 13 件を、変更の前の `src/`（normativepdf 0.10.2）で回した。**9 件が落ち、4 件が通った。** 落ちたもの: 001 の `/Kids` の 2 件（項目が `[5]` だけ・7 件のはずが 2 件）、002 の 2 件（`/ParentTreeNextKey` が無いと鍵が 0）、003 の 3 件（断らない）、004（項目が外れない）、005 の「`/Limits` の範囲に鍵が入らない」（`/Limits` を見ずに見つける）。通ったもの: 001 の `/Nums`、003 の「タグの無い文書」、005 の残り 2 件。提案が「コードを読んだだけ」としていた 2 点（`/ParentTreeNextKey` が無いと鍵 0 を使う、`flatten_form` が `/Kids` の形で何も外さない）は、これで測った |
| 検体の誤り 1 件 | 005 の 1 つ目は、最初は変更の前の `src/` でも落ちた。検体の本文が 1 つの段落で、3 ページ目から始まる構造要素が無かったため（§12.3.2.3 の手順で 1 ページ目に着く）。段落を 1 行ずつに分けて直した。直した後は、提案の見込みどおり変更の前でも通る |
| 実装を逆にする確認 | 13 通り。12 通りでテストが落ちた。1 通り（`struct-dest.ts` で、引けなかった結果を null として読む）は、結果が同じになる書き換えだった。最初の回で落ちなかったものが 1 通りあった（`flatten_form` で、外す前に木の全体を読んで断る処理を外しても、1 つ目の鍵を外す処理が同じ例外を投げる）。ウィジェットの鍵が 2 つとも `/Limits` に従うと引けない検体を足して、落ちるようにした |
| テスト | `npm test` 591 → 608 件。`TEST_FONT_PATH` なしで 552 通過・56 skip、ありで 607 通過・1 skip |
| 変わらないこと | 根が `/Nums` の文書（5 ページ、ウィジェット 2 つ）に `add_annotation`・`add_annotation`（2 回目）・`tag_form_fields`・`flatten_form` をかけ、0.31.1 の dist とこの変更の dist の出力を比べた。`SOURCE_DATE_EPOCH` を固定すると、4 つの出力は SHA-256 まで同じ。0.31.1 を 2 回回しても同じ |
| S1000D Issue 4.2 | `add_annotation`（1 ページ目、`square`、`alt` あり）。pikepdf 10.16.0 で数えた。入力: 項目 12,895・節 429・根 68593・`/ParentTreeNextKey` 13326。0.31.1: 項目 1・節 1・根 290182・親ツリーに項目の無いページ 3,489・注釈 9,417。この変更: 項目 12,896・節 429・根 68593・`/ParentTreeNextKey` 13327・足した注釈の `/StructParent` 13326・項目の無いページ 0・注釈 1（入力にもある鍵 29）。`qpdf --check` は何も報告しない。時間は 0.31.1 が 7.9 秒、この変更が 8.9 秒（Linux x64、Node 22、各 1 回） |
| `/Kids` の形のフォーム | 親ツリーを `/Kids` の形（節 6）にした文書に `tag_form_fields` → `flatten_form`。pikepdf: 鍵 0〜4 → 0〜6（`Form` 要素 2）→ 0〜4（`Form` 要素 0）。`/ParentTreeNextKey` は 5 → 7 → 7。`qpdf --check` は 2 つとも何も報告しない |
| 増分更新 | `preserveSignatures: true` で、`/Kids` の形の親ツリーを持つ文書に `add_annotation`。元のバイト列は先頭からそのまま残り、足したのは 2,478 バイト。pikepdf で鍵 0〜5・根は `/Kids`・`/ParentTreeNextKey` 6。`qpdf --check` は何も報告しない。仕様 ID の無い回帰テストを 1 件足した |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 2 件。(1) `flatten_form` は、鍵を外す前に親ツリーの全体を読み、記録が 1 つでもあれば断る（外す鍵が `/Limits` に従うと引けない木でも、黙って進めないため。003 の範囲）。(2) エラーの `detail` に `cause`（normativepdf の例外の文）を入れる |
| 公開する形の変更 | ツールの引数と成功の応答は変わらない。エラーの `detail` に `reason: "PARENT_TREE"` と `anomalies`（文字列の配列）が増える |
| 測っていないもの | `/ParentTree` が構造木の根の中の直接オブジェクトである文書。PDF/UA-1 の適合（veraPDF。この変更は適合を判定しない） |
| CI の一覧 | check:engines・check・typecheck・test（両方）・build が終了コード 0。`openspec validate --all` は 10 件とも通り、この変更に警告は無い（前からある 500 字超の警告が 4 件）。`spec-ids check` は終了コード 0。`spec-ids pr-scope` は archive の後に回す |
| 実装後に仕様を読み返した回数 | 1 回 |
