# 記録: range-read-incremental

- 版: 提案の時点で pdf-writer-mcp 0.38.0。minor の案（0.39.0）。normativepdf を 0.13.0 に上げた
- きっかけ: pdf-agent-stack#74（範囲ごとの読み）。verify（pdf-verify-mcp#74）と normativepdf の追記分の口（normativepdf#18、0.13.0）の後
- 人が判断した箇所: 2026-12-20 00:0x JST、本人が「writer の /ByteRange の数え方を署名フィールドから辿る形に変える」を妥当とし、孤立した署名辞書の検体・ゴールデンの有無を調べ、差を仕様・テスト・説明に書くこととした（会話）。仕様 PR #80 は本人が承認・マージした（2026-12-20）
- 公開版との比較: npm の 0.38.0 と、このブランチの `dist` を、同じ検体（古典の相互参照表・相互参照ストリーム × `/ID` あり・なしの 4 つ。どれも `tests/helpers/signature-field.ts` で署名フィールドを付けた）と `SOURCE_DATE_EPOCH` で動かし、`preserveSignatures: true` の 7 ツール（`set_metadata`・`add_annotation`・`add_bookmarks`・`attach_file`・`stamp_page_numbers`・`add_watermark`・`ensure_tagged`）の 28 通りで、出力の SHA-256・`warnings` の数・`bytes` がすべて同じだった
- メモリー（199,231,065 バイトの署名付きの検体、`set_metadata`、`process.resourceUsage().maxRSS`）: 0.38.0 は 479〜481 MiB・1.0〜1.1 秒、このブランチは 103〜106 MiB・0.2 秒。出力のバイト列は同じ
- 受入テスト: `tests/range-read-incremental.test.ts`（INCREMENTAL-UPDATE-001〜004、COMMON-ERRORS-017）と `tests/byte-range-fit.test.ts` の 011 に足した 5 件。main の実装に戻すと 5 件落ちる（001 の大きな入力、002 の失敗、017 の書き換え、011 の孤立した署名辞書とコメント）。ほかは 0.38.0 でも通る歯止め（出力が 0.38.0 と同じであること）
- 検体の差し替え: コメントの行（`% /ByteRange [...]`）で署名ありを装っていた 8 ファイルを `withSignatureField`（増分更新で署名フィールドと署名辞書を足す）に替えた。期待値を変えたのは 2 か所:
  - `tagged-incremental.test.ts` の `taggedWidgets` を 2 → 3（検体の署名フィールドのウィジェットも Form で包まれる）
  - 同じファイルの DocMDP の検体は、pdf-lib で全体を書き直した後に署名フィールドを付け直す（付けてから書き直すと、どの配列も合わず 016 で先に断られる。0.38.0 ではコメントの行が書き直しで消え、署名なしとして DocMDP の判定まで進んでいた）
  - `incremental.test.ts` の先頭にバイトがある検体は、ずらしてから署名を付ける形にした（付けてからずらすと 016 で断られる）
  - `edit-refusals.test.ts` の暗号化された検体はコメントの行のまま（暗号化された文書はバイト列の走査で数える）
- 仕様と実装のずれ: 無し
- 確かめていないこと: tasks 4.2（実物の検体 `selfmade-pades-lta.pdf`・`dss-pades-5sigs-doctimestamp.pdf`・veraPDF コーパスの `6-1-12-t01-pass-a.pdf` の署名辞書がフィールドから辿れるか。クラウドに無い）、4.3（実物の署名を持つ出力を verify で読む）。Mac で行う
- `openspec validate --all --strict`: main でも common-errors（005 が 500 文字超）と locations が赤。この変更の MODIFIED 011 も 500 文字を超え、common-errors の警告が 1 つ増えた（仕様 PR の段の `openspec validate range-read-incremental --strict` は通っていた）。承認済みの文なので、この実装 PR では書き換えない。分けるなら次の仕様 PR で
