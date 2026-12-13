# 記録: form-argument-errors

- 版: 提案の時点で pdf-writer-mcp 0.35.1（main `a1d5598`）。OpenSpec 1.14.1
- きっかけ: #51（Grok Build の評価 G-52。0.31.1 で測った応答）
- 提案を書く前に確かめたこと（2026-12-13）: フォームの引数の誤りを素の `Error` で投げている箇所は 5 つ（proposal.md の表）。素の `Error` は `src/errors.ts` で `INTERNAL_ERROR` になる。応答は測っていない
- 仕様の確認: この変更はエラーの `code` と `detail` だけで、PDF の条文に当たる点は無い（フィールドの種類は ISO 32000-2 §12.7 の `FT` から決めているが、決め方は変えていない）
- 人が判断した箇所: （未記入。proposal.md の「人が判断すること」の 1〜5）
