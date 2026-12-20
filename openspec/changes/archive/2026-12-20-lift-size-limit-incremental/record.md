# 記録: lift-size-limit-incremental

- 版: 提案の時点で pdf-writer-mcp 0.40.0。minor の案（0.41.0。断っていた入力が通るようになる）
- きっかけ: pdf-agent-stack#74。2026-12-20 11:1x JST に本人がカードで「範囲ごとに読む経路から上限を外してから 2 段に進む」を選んだ
- 人が判断した箇所: 仕様 PR #85 を本人が承認・マージ（11:2x JST）。実装の前の計測で範囲ごとの読みが効くのは set_metadata だけと分かり、本人がカードで「normativepdf を直し対象を 4 つに」を選んだ（11:23 JST）。normativepdf の変更 scan-without-stream-data（normativepdf#19・#20、0.13.1）の後、対象を 4 ツールに絞る出し直しの仕様 PR #86 を本人が承認・マージ（12:56 JST）
- 実装: writer#87（`openForEdit` の `rangeReadWithoutSizeLimit` を 4 ツールのサービスだけが渡す）。依存の normativepdf 0.13.1 への更新と archive は、この後の PR
- 受入テスト: `tests/range-read-incremental.test.ts` の 005 の 4 件（4 ツールが上限を超える入力に増分更新を足し、上限を上げたときと同じ出力・対象外の `stamp_page_numbers` は断る・base64 は断る・鎖が切れた文書は回復読みの前に断る）。サービスから印を外すと 1 件目が、`stamp_page_numbers` に印を付けると 2 件目が落ちる
- メモリー（normativepdf 0.13.1、Linux x64・Node 22.23.5、`preserveSignatures: true`・`outputFile`、上限 1 MiB、1 回ずつ）: 199 MiB（画像 2,000）の検体で set_metadata 98・add_annotation 102・add_bookmarks 108・attach_file 107 MiB、157 MiB（150 MiB の内容ストリーム）の検体で 106・101・106・108 MiB。どれも成功。`stamp_page_numbers` は `FILE_TOO_LARGE`
- 仕様と実装のずれ: 無し
- 確かめていないこと: 実物の PAdES 検体での確認（Mac）、`tag_form_fields` のメモリー（フォームの検体が無い）
