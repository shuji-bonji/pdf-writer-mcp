# 記録: form-argument-errors

- 版: 提案の時点で pdf-writer-mcp 0.35.1（main `a1d5598`）。OpenSpec 1.14.1
- きっかけ: #51（Grok Build の評価 G-52。0.31.1 で測った応答）
- 提案を書く前に確かめたこと（2026-12-13）: フォームの引数の誤りを素の `Error` で投げている箇所は 5 つ（proposal.md の表）。素の `Error` は `src/errors.ts` で `INTERNAL_ERROR` になる。応答は測っていない
- 仕様の確認: この変更はエラーの `code` と `detail` だけで、PDF の条文に当たる点は無い（フィールドの種類は ISO 32000-2 §12.7 の `FT` から決めているが、決め方は変えていない）
- 人が判断した箇所（2026-12-14）: 1〜4 は案のとおり（`kind`、`INVALID_ARGUMENT` + `FIELD_NOT_FILLABLE`、1,000 件、`tag_form_fields` も一緒）。5 版は 0.36.0（`file-size-limit-from-env` と同じ版）
- 今の応答の測定（tasks.md の 1.2。2026-12-14）: 公開版 0.35.1 を stdio で起動し、`fill_form` の 5 件（無い名前、`agree: "maybe"`、`plan: "__none__"`、`color: "green"`、署名フィールド）が `INTERNAL_ERROR`・`retryable: false`・`detail` なしであることを確かめた。`tag_form_fields` の `labels` は、タグ付きのフォームが要るので stdio では測らず、コードを読んだ
- 実装を外して受入テストが落ちることを確かめた
- 仕様と実装のずれ: なし。ラジオボタンの選択肢に無い値（提案の表の「選択肢に無い値」の 2 か所目）も同じ形にし、テストに入れた
