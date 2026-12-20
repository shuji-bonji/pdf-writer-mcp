## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）
- [x] 1.2 normativepdf を 0.13.0 に上げる（`appendUpdateSection`・`PdfDocumentEditor.open(ByteInput)`）

## 2. 受入テストを先に書く

- [x] 2.1 SPEC-WRITER-INCREMENTAL-UPDATE-001〜004、SPEC-WRITER-COMMON-ERRORS-011（足した Scenario）・017 の Scenario をテストにし、describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる
- [x] 2.2 0.38.0 の出力を記録する（001・003 の比較のため。古典の相互参照表と相互参照ストリーム、`set_metadata`・`add_annotation`・`add_bookmarks`）
- [x] 2.3 検体を替える: `tests/byte-range-fit.test.ts` の `appendSignature` を、署名フィールドも足す形にする。コメントで署名ありを装う 8 ファイル（`editor`・`edit-open`・`incremental-append`・`incremental`・`preserve-v10`・`edit-refusals`・`ensure-tagged`・`tagged-incremental`）を、本物の署名フィールドを持つ検体（共通の helper）に替える。期待値を変えたところは record.md に理由を書く

## 3. 実装

- [x] 3.1 入力のファイルの読み口（pdf-verify-mcp の `src/services/file-byte-source.ts` と同じ形。64 KiB の塊・大きさと更新時刻の確認）
- [x] 3.2 `src/services/signature-scan.ts`: フィールドから辿る数え方と、暗号化された文書の塊ごとの走査
- [x] 3.3 `src/services/edit-open.ts`: `preserveSignatures: true` のときは読み口で開く。回復読み（鎖が切れた文書）は今のまま全体を読む
- [x] 3.4 `src/services/incremental-append.ts`: `/ID` のダイジェストを塊ごとに、出力を一時ファイルへの複製 + `appendUpdateSection` の追記分にし、置き換える。base64 で返すときは全体を作る
- [x] 3.5 `opened.bytes` を使う箇所（`edit-bookmarks`・`edit-metadata` の長さ、`edit-ensure-pdfa` のヘッダー、`describeOutput`）を読み口に替える
- [x] 3.6 文: `FILE_TOO_LARGE` の `hint`（増分更新は入力の全体を持たないこと）、README（英・日）、CHANGELOG（孤立した署名辞書とコメントを数えなくなったことを書く）
- [x] 3.7 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 大きな署名付きの検体（190 MiB 程度）で、`preserveSignatures: true` の `set_metadata` の最大の常駐メモリーを 0.38.0 と比べる
- [x] 4.2（2026-12-20 Mac で実施。結果と差は record.md。dss の差は 0.39.0 の不具合で、`fix/count-signatures-after-recovery` で直した）実物の署名付きの検体（`selfmade-pades-lta.pdf`・`dss-pades-5sigs-doctimestamp.pdf`・veraPDF コーパスの `6-1-12-t01-pass-a.pdf`）で、012 の Scenario の数が変わらないことを確かめる（署名辞書がフィールドから辿れるか）。手元（Mac）で
- [x] 4.3（2026-12-20 Mac で実施。編集できた 5 検体すべてで判定が同じ。record.md）出力を pdf-verify-mcp の `verify_signatures` で読み、元の署名の判定が 0.38.0 の出力と同じであることを確かめる
- [x] 4.4 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.5 `openspec archive range-read-incremental --yes`
