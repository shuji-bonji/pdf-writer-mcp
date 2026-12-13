# 記録: file-size-limit-from-env

- 版: 提案の時点で pdf-writer-mcp 0.35.1（main `a1d5598`）
- きっかけ: pdf-agent-stack#67（3 サーバーの `FILE_TOO_LARGE` をそろえる）。規約は pdf-agent-stack の `docs/specs/06` §2.3（2026-12-13 の追記）
- 人が判断した箇所（2026-12-13）: `detail` の項目名は camelCase。上限は環境変数で変えられるようにする。既定は 3 サーバーでそろえて 200 MiB（メモリーの測定を見たうえで）。環境変数の名前は `PDF_WRITER_MAX_FILE_SIZE_MB`。`merge_pdfs` は入力の合計にも上限を当てる
- 提案を書く前に測ったこと: proposal.md の「測ったこと」
- 仕様の確認: この変更は上限の値とエラーの形だけで、PDF の条文に当たる点は無い
- 仕様 ID: 008 は開いている #62 が使っているので、009・010 を使った
- 人が判断した箇所（2026-12-14）: 版は 0.36.0。`merge_pdfs` の合計で断るときの `detail` は案のとおり（`reason: "TOTAL_INPUT_SIZE"`・`argument: "inputPaths"`・`sizeBytes` は合計）。#62 と同じ版・同じ実装の PR にまとめた
- 実装（2026-12-14）: `src/services/edit-open.ts` で `stat` を先に行い、大きさを比べてから読む。読んだ後にも比べる（`stat` と読みのあいだにファイルが大きくなった場合）。`merge_pdfs` は、開く前に全部の入力を `stat` する
- 受入テストの検体: 最初、ページに `/Resources` の無い PDF を使い、上限の内でも `INVALID_PDF`（R-7.7.3.4-2）で落ちた。検体に `/Resources << >>` を足した（writer は書き出す前にページの木を条文で確かめる）
- 実装を外して受入テストが落ちることを確かめた
- 仕様と実装のずれ: なし
