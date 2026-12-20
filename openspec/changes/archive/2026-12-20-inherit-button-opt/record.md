# Record

- 版の案: 0.42.2
- 見つけた経緯: pdf-reader-mcp#93 のコメントを条文と照らしたとき、Table 230 の `Opt` が inheritable だと気づいた（2026-12-20）。reader は pdf-reader-mcp#132 で直す
- 人が判断した箇所: writer も直すこと（本人、2026-12-20 23:53 JST にカードで選択）。承認コミット 3b9edc0
- 仕様と実装のずれ: `fill_form` の値の読み書きを定めた capability が無かった。form.test.ts は pdf-lib でラジオを組み、`/Opt` が終端フィールドに置かれるので、祖先の `/Opt` を試していなかった
- 確認: `npm test` 703 件通過・57 件 skip、`TEST_FONT_PATH` 付きで 753 件通過・7 件 skip。typecheck・biome
