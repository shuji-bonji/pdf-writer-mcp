---
approved: 2026-12-20
pr: 80
implementation: required
targets: [incremental-update, common-errors]
---

# Proposal

## Why

`preserveSignatures: true` の編集（増分更新）は、入力のファイル全体をメモリーに読み、元のバイト列と追記分をつないだ全体を 1 つの `Uint8Array` にしてから書き出しています（`src/services/edit-open.ts` の `readFile`、`src/services/incremental-append.ts` の `appendUpdate`）。増分更新は元のバイト列を変えないので、元のファイルを読み直す必要はありません。それでも 200 MiB の署名付き PDF に注釈を 1 つ足すだけで、入力と出力の 2 つ分がメモリーに載ります。

pdf-agent-stack#74 で、範囲ごとの読みへの切り替えを先に進めると決まりました（2026-12-14 の本人のコメント）。verify の署名の検証は pdf-verify-mcp#74 で、normativepdf の追記分だけを返す口（`appendUpdateSection`）と `PdfDocumentEditor.open(ByteInput)` は normativepdf 0.13.0（normativepdf#18）で入りました。この変更は、writer の増分更新をその上に載せます。

もう 1 つ、署名辞書の数え方を変えます。今はファイル全体のバイト列から `/ByteRange` を探しているので、全体を読まずに済ませるには数え方も変える必要があります。

## What Changes

- incremental-update（ADDED 001）: `preserveSignatures: true` で `outputFile` に書く編集は、入力のファイル全体を 1 つのバイト列として持たない。入力は 1 回 65,536 バイト以下の読みで読み、出力は入力のファイルを複製してから normativepdf の `appendUpdateSection` が返す追記分を後ろに足す。出力のバイト列は 0.38.0 と同じ。
- incremental-update（ADDED 002）: 出力は同じフォルダーの一時ファイルに書き、書き終えてから出力のパスに置く。`overwrite: true` で入力と同じパスを指しても、途中で失敗したときに入力が残る。
- incremental-update（ADDED 003）: `/ID` の第 2 要素のダイジェスト（§14.4）は、元のバイト列を塊ごとに読んで計算する。値は 0.38.0 と同じ。
- incremental-update（ADDED 004）: base64 で返すとき（`returnBase64: true`、または出力のパスが無いとき）は、今までどおり出力の全体をメモリーに持つ。
- common-errors（MODIFIED 011）: 暗号化されていない文書の `/ByteRange` は、catalog の `/AcroForm` の `/Fields` から `/Kids` を辿り、`FT` が `Sig` のフィールドの `V` の署名辞書から読む。どのフィールドからも辿れない署名辞書は数えない。暗号化された文書は今のバイト列の走査で数える（ただし塊ごとに読む）。
- common-errors（ADDED 017）: 読んでいるあいだに入力のファイルが変わったら、`INVALID_ARGUMENT`（`detail.reason` は `FILE_CHANGED`）で断り、出力を作らない。pdf-verify-mcp の SPEC-VERIFY-COMMON-ERRORS-007、pdf-reader-mcp の 010 と同じ形。

変えないもの: 全体を書き直す編集（`preserveSignatures` なし）、大きさの上限（SPEC-WRITER-COMMON-ERRORS-009・010。2 段の上限は #74 の次の段で決める）、`/Prev` の鎖が切れた文書の回復読み（ファイル全体から `startxref` を拾う。壊れた文書だけの道なので、全体を読むまま残す）、012〜016 の判定と文。

## 数え方を変えると、何が変わるか

ISO 32000-2 §12.7.5.5 は「署名フィールドの `FT` は `Sig` で、フィールドの値（`V`）は、あれば署名辞書である（shall）」と定めています。署名辞書はフィールドの値として置かれるもので、フィールドから辿れない署名辞書は、ビューアも検証器も署名として扱いません（pdf-verify-mcp の `verify_signatures` もフィールドから辿ります）。数えないことが、この変更の意図した結果です。

| 入力 | 0.38.0 | この変更の後 |
| --- | --- | --- |
| 署名フィールドの `V` にある署名辞書 | 数える | 数える（変わらない） |
| どのフィールドからも辿れない署名辞書（孤立した署名辞書） | 数える | **数えない** |
| コメントの中の `% /ByteRange [0 0 0 0]` | 数える（配列として読めるため） | **数えない** |
| 内容ストリームの文字列の `/ByteRange` という語だけ | 数えない | 数えない（変わらない） |
| 暗号化された文書の署名辞書 | バイト列の走査で数える | バイト列の走査で数える（変わらない） |

孤立した署名辞書を持つ検体とゴールデンを調べた結果（2026-12-20、main の f65c0ab）:

- ゴールデンは無い。
- 孤立した署名辞書を作っているのはテストの検体だけ。`tests/byte-range-fit.test.ts` の `appendSignature`（増分更新で署名辞書だけを足し、フィールドを足さない）を使う 2 つ（`signed-twice.pdf`・`rewritten-plus-one.pdf`）と、`encryptedSignedPdf`（暗号化されているので、この変更でもバイト列の走査で数える）。
- コメントで署名ありを装っている検体が 8 ファイルにある（`editor`・`edit-open`・`incremental-append`・`incremental`・`preserve-v10`・`edit-refusals`・`ensure-tagged`・`tagged-incremental` の各テスト）。

実装 PR では、これらを本物の署名フィールドを持つ検体に替え（`appendSignature` もフィールドを足す形にする）、孤立した署名辞書とコメントを数えないことを 011 の Scenario としてテストに残します。

## 人が判断すること

1. **数え方を変えること**（上の表）。2026-12-20 00:0x JST に本人が「妥当、ただし差を仕様とテストで明示する」とした（pdf-agent-stack#74 の決めること 3）。この提案の表と 011 の Scenario がその明示です。
2. **暗号化された文書はバイト列の走査のまま**にすること。鍵を導けない文書はフィールドを辿れないので、どちらの暗号化文書も同じ数え方にそろえる案です（005 の判定と文は変わらない）。
3. **出力を一時ファイルから置くこと**（002）。0.38.0 は出力のパスに直接書いていたので、失敗したときに途中までのファイルが残ることがありました。入力と同じパスに書く場合は、入力の複製から始めるので、この形が要ります。
4. **版**: 応答の形は変わらず、署名の数え方が変わるので minor の案（0.39.0）。normativepdf を 0.13.0 に上げます。

## Impact

- `preserveSignatures: true` の編集のメモリーが、入力の大きさに左右されなくなる（base64 で返すときを除く）
- 孤立した署名辞書だけを持つ文書は、フラグ無しの編集で `SIGNED_PDF` にならなくなる
- テストの検体（上の 8 ファイルと `byte-range-fit` の 2 つ）を、本物の署名フィールドを持つ形に替える
