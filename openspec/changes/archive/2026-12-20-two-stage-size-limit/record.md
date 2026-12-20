# 記録: two-stage-size-limit

- 版: 実装の時点で pdf-writer-mcp 0.41.0（main `7ac12b3`）。版は proposal の案どおり 0.42.0（リリース時に決める）
- きっかけ: pdf-agent-stack#74 の最後の段。仕様 PR は #89（2026-12-20 承認・マージ）
- 人が判断した箇所（2026-12-20、#89 の承認）: 応答の項目は最上位の `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }`。`merge_pdfs` の合計が天井を超えるときの `detail.reason` は `OVER_CEILING`（`argument: "inputPaths"` と `error` の文で合計であることを示す）
- 「応答の文に書く」は、編集の応答に文の項目が `warnings` しか無いので、`warnings` に 1 文を足した
- 受入テスト: `tests/file-size-limit.test.ts` に 15 件（019 の Scenario 3 件と、基準以下で何も足さない・増分更新とページの複製の編集にも当たる・入力を開くツールだけが引数を持つ、020 の 1 件、021 の Scenario 3 件と、`merge_pdfs` の合計の `OVER_CEILING`・案内どおりに天井を上げると編集できる）。009・010 の完全一致のテスト 3 件を 020 に合わせて直した
- 実装を外して（`src/` を main に戻して）受入テストが落ちることを確かめた: このファイルの 22 件のうち 15 件が落ちる
- 019 の「出力は基準を上げて同じ引数で書いた出力と同じ」は、`rotate_pages` の出力のバイト列が同じことで確かめた
- `SPEC-WRITER-LOCATIONS-006` のテスト（名前に path・dir・file・folder を含む引数はすべて場所の検査の一覧にある）は、`allowLargeFile` を拾って落ちた。真偽値の引数は値がパスにならないので、型が boolean の引数を外した。仕様の文は変えていない
- テスト: `npm test` 699 件通過・57 件省略、`TEST_FONT_PATH` 付きで 749 件通過・7 件省略。`npm run check` の警告 1 件・情報 1 件は main と同じ
- 仕様と実装のずれ: 無し
- 測っていないもの: メモリーと時間。編集の処理は変えていないので、#74 の 2026-12-14 のコメントの値（999 MiB で `set_metadata` 2.1 GiB・7 秒、`merge_pdfs` 499 MiB × 2 で 2.2 GiB）から変わらない
