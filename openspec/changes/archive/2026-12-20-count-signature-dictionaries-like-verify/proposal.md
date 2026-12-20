---
approved: 2026-12-20
pr: 83
implementation: required
targets: [common-errors]
---

# Proposal

## Why

writer 0.39.0（変更 `range-read-incremental`）は、暗号化されていない文書の署名辞書を catalog の `/AcroForm` の `/Fields` から辿って数えるようにしました（SPEC-WRITER-COMMON-ERRORS-011）。その提案は「フィールドから辿れない署名辞書は、pdf-verify-mcp の `verify_signatures` も署名として扱わない」を理由の 1 つにしていましたが、**これは事実と違いました**。

verify 0.41.0 の `parsePdfInput`（`src/services/pdf-parser.ts`）は `/AcroForm` を見ません。相互参照に載っている間接オブジェクトのうち、`/ByteRange` と `/Contents` を両方持つ辞書をすべて署名として報告します。署名フィールド（`FT` が `Sig` で `V` を持つ辞書）は、名前（`fieldName`）を引くためだけに使い、どのフィールドからも指されない辞書も `fieldName: null` で報告します。

2026-12-20 に本人の Mac で実物の検体を確かめたところ、veraPDF コーパスの `6-1-12-t01-pass-a.pdf`（署名フィールド `Signature2` がページの `/Annots` にあり、文書に `/AcroForm` が無い）で、writer 0.39.0 は署名を 0 と数え、verify 0.41.0 は `Signature2` を報告しました。writer が数えなかった署名は、フラグ無しの編集で `SIGNED_PDF` にならず、ファイル全体が書き直されて壊れます。本人の判断で、writer の数え方を verify に合わせます（2026-12-20 10:1x JST。「verify と同じ規則で数える」を選んだ。フィールドだけを広げる案は選ばなかった）。

## What Changes

- common-errors（REMOVED 011・ADDED 018）: 暗号化されていない文書では、相互参照に載っている間接オブジェクト（オブジェクトストリームの中のものを含む）のうち、`/ByteRange` と `/Contents` を両方持つ辞書を署名辞書として数える。verify 0.41.0 の `verify_signatures` と同じ規則。ファイルの中にあるオブジェクトは先頭の辞書だけを読み、ストリームの中身は読まない（変更 `range-read-incremental` の 64 KiB 以下の読みを保つ）。`/Prev` の鎖が切れた文書では、回復した相互参照で数える（writer#82 で直した順を仕様に書く）。
  - 011 を MODIFIED にしないのは、011 の Scenario「どのフィールドからも辿れない署名辞書は数えない」の結果が逆になるためです。MODIFIED は既存の Scenario を消せず（`openspec validate --strict`）、名前を残すと名前と中身が食い違います。同じ ID で REMOVED と ADDED を並べることは `spec-ids check` が採番の衝突として止めるので、新しい ID 018 にしました。
- common-errors（MODIFIED 005）: 011 を名指していた 2 か所を 018 に書き換える。ほかの文は変えない。
- 変えないもの: 暗号化された文書の数え方（バイト列を 64 KiB 以下の塊で走査する）、整数の組として読めない `/ByteRange` を数えないこと、012〜017 の判定と文。

版の案: writer 0.40.0（minor。`SIGNED_PDF` で断る文書が増える）。

## 数え方を変えると、何が変わるか

| 入力 | 0.38.0 | 0.39.0 | この変更の後 |
| --- | --- | --- | --- |
| `/AcroForm` の署名フィールドの `V` にある署名辞書 | 数える | 数える | 数える |
| `/AcroForm` が無く、ページの `/Annots` の署名フィールドの `V` にある署名辞書（`6-1-12-t01-pass-a.pdf`） | 数える | **数えない** | 数える |
| どのフィールドからも指されない署名辞書 | 数える | **数えない** | 数える |
| コメントの中の `% /ByteRange [0 0 0 0]` | 数える | 数えない | 数えない |
| 内容ストリームの文字列の `/ByteRange` という語だけ | 数えない | 数えない | 数えない |
| 暗号化された文書の署名辞書 | バイト列の走査 | バイト列の走査 | バイト列の走査 |

コメントや内容ストリームの中の文字列は、間接オブジェクトの辞書ではないので数えません（0.39.0 で直したことは残ります）。

## 影響

- writer の `tests/byte-range-fit.test.ts` の「どのフィールドからも辿れない署名辞書は数えない」（013 の「1 of the 2」の検体）は、`found` が 1 から 2 に戻ります（0.38.0 と同じ）。018 の Scenario のとおりにテストを書き換えます。
- テストの仕様 ID（`SPEC-WRITER-COMMON-ERRORS-011`）を 018 に書き換えます（`tests/byte-range-fit.test.ts`・`edit-open`・`editor`・`edit-refusals`・`incremental-append`、`tests/helpers/signature-field.ts`、`src/` のコメント）。
- writer 0.39.0 の CHANGELOG の「Viewers and pdf-verify-mcp's `verify_signatures` do not treat such a dictionary as a signature either」は、実装 PR の CHANGELOG で訂正します。
- 実装は `src/services/signature-scan.ts` の `countSignatureFields` を置き換えます。verify の `dictsWithKeys` と同じく、相互参照の項目ごとに先頭の辞書を字句として読み、2 つの鍵を持つものだけを読みます。
