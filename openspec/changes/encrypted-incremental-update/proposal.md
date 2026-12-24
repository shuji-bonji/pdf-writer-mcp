---
approved: 2026-12-25
pr: 96
implementation: required
targets: [common-errors, incremental-update]
---

# Proposal

暗号化された PDF に、`preserveSignatures: true` の編集（増分更新）を書けるようにします。足すオブジェクトは元の文書と同じ鍵で暗号化し、暗号化辞書の `P`（ISO 32000-2 §7.6.4.2 Table 22）が許さない操作は断ります。

## Why

#95（暗号化した増分更新を、`P` を守る形で実装する予定）の実装です。#46 で「今は実装しない」と決めたあと、#95 が挙げた着手条件がそろいました。

- **normativepdf:** 0.16.0（shuji-bonji/normativepdf#25・#26・#27）で、開いた文書の鍵で暗号化する `PdfDocument.updateEncryptor(random)`、増分更新の `random`、`PdfDocument.encryption.p` が入りました。
- **検体:** pikepdf で暗号化し pyHanko で署名した 12 個（`P` が 5 通り、相互参照が表とストリーム）を自作しました。作成スクリプトは shuji-bonji/normativepdf#25 のコメントにあります。normativepdf 0.16.0 でこの 12 個に増分を書き、`qpdf --check`・`qpdf --decrypt`・poppler の `pdfsig`・pdf-verify-mcp の `verify_signatures` で確かめてあります（署名は足す前も後も valid）。
- **条文:** #46 で読んでいなかった節を、2026-12-25 JST に pdf-spec-mcp 0.15.0（`iso32000-2`、2020 年版の本文）で確かめました。

今の writer は、trailer に `/Encrypt` がある入力をどのフラグでも `ENCRYPTED_PDF` で断ります（SPEC-WRITER-COMMON-ERRORS-004・005）。

## 条文（言い換え）

| 節 | 内容 |
| --- | --- |
| §7.5.6 | 増分の trailer は、直前の trailer の `Prev` 以外の項目をすべて持つ（shall）。元の内容に手を付けない（shall） |
| §7.6.2 | 暗号化は文書のすべての文字列とストリームに掛かる。例外は trailer の `ID`、暗号化辞書の中の文字列、署名辞書の `Contents` など |
| §7.6.4.1 | PDF reader は、ファイルの許可に従って利用者アクセスを制限する（shall）。主語は PDF reader で、書く側を名指しした文は見つからなかった。既存の署名フィールドへの署名は、既存のフィールドへの入力に当たる |
| §7.6.4.2 Table 22 | ビット 4: ビット 6・9・11 が扱うもの以外の、文書の内容の変更。ビット 6: テキスト注釈の追加・変更とフォームの入力。ビット 4 も 1 なら、フォームフィールドの作成・変更。ビット 9: 既存のフォームフィールドへの入力（ビット 6 が 0 でも）。ビット 11: 文書の組み立て（ページの挿入・回転・削除、しおりとサムネイルの作成。ビット 4 が 0 でも） |
| §7.6.4.4 | `Perms` と `P` の一致は、Algorithm 2.A の手順 f では shall、Algorithm 13 では should。合わない文書を読む側がどう扱うかを書いた文は見つからなかった |
| §14.4 | `ID` の 1 番目の要素は更新しても変えない（shall not）。2 番目は、最後に更新した時点の内容に基づく値（shall） |
| §12.8.2.2 | 暗号化の `P` と DocMDP の許可の関係を書いた文は無い |

読んでいないもの: §12.8.6（許可辞書）、2020 年版より後の正誤表、PDF/A（ISO 19005）の暗号化の条文。

## What Changes

- common-errors（REMOVED 004・005）: 「暗号化された文書はどのフラグでも断る」「復号してから渡すよう案内する」の 2 つを外します。
- common-errors（ADDED 022）: 暗号化を署名より先に確かめる。`preserveSignatures` の無い編集は、今までどおり `ENCRYPTED_PDF`。増分で書ける文書とツールのときだけ、`next_actions` に `retry_with_preserveSignatures` を書く。
- common-errors（ADDED 023）: `ENCRYPTED_PDF` の `detail.encryption` に、鍵を導けたか・`V`・`R`・`P`・増分で書けるか・書けない理由を書く。
- common-errors（ADDED 024）: `P` が許さない操作は、新しいコード `ENCRYPTION_PERMISSION_DENIED` で断る。ツールごとに要るビットを決める。
- common-errors（ADDED 025）: `ENCRYPTION_PERMISSION_DENIED` は、復号して回避する手を案内しない。
- incremental-update（ADDED 006）: 暗号化文書への `preserveSignatures: true` の編集は、足すオブジェクトを暗号化して増分で書く。対象は `V` 5・`R` 6・`AESV3` で、8 ツール。
- incremental-update（ADDED 007）: 暗号化した増分の IV は実行ごとの乱数で、`SOURCE_DATE_EPOCH` を設定しても出力のバイト列は再現しない。
- 依存: `normativepdf` を 0.13.1 から 0.16.0 に上げる。

変えないもの: 暗号化されていない文書の動作。ページを複製して新しい文書を作るツール（`merge_pdfs`・`split_pdf`・`extract_pages`・`delete_pages`・`reorder_pages`）と、増分で書けないツール（`rotate_pages`・`fill_form`・`flatten_form`）が暗号化文書を断ること。`password` の引数は足しません。

## ツールと `P` のビット（024 の表）

| ツール | 要るビット | 根拠 |
| --- | --- | --- |
| `add_bookmarks` | 11 | Table 22 の明文（しおりの作成） |
| `add_annotation` | 6。タグ付きの文書では 6 と 4 | ビット 6 は Table 22 の明文（注釈の追加）。Table 22 は「テキスト注釈」と書いていて、ほかの種類の注釈に当てるのは解釈。タグ付きの文書では構造木も書き換えるので、ビット 4 も求める（解釈） |
| `tag_form_fields` | 6 と 4 | フォームフィールドの変更（Table 22 のビット 6 の後半）と、構造木の変更（解釈） |
| `set_metadata`・`attach_file`・`ensure_tagged`・`stamp_page_numbers`・`add_watermark` | 4 | 解釈。Table 22 のどのビットにも名前が無く、ビット 6・9・11 に当たらない内容の変更として読んだ |

`ensure_pdfa` は、暗号化文書では今までどおり `ENCRYPTED_PDF` で断ります（増分で書けないツールとして扱います）。

## 人が判断すること

1. **writer も `P` を守る。** §7.6.4.1 の shall の主語は PDF reader で、書く側への明文はありませんでした。#95 の予定 1 のとおり、writer も同じ制限を守る、という方針として書きました。
2. **上の表。** 明文があるのは `add_bookmarks`（ビット 11）と `add_annotation` のビット 6 だけです。ほかは解釈で、迷うものは厳しい側（ビット 4 も求める）に置きました。
3. **コードの名前。** `ENCRYPTION_PERMISSION_DENIED` の案です。`PERMISSION_DENIED` は、出力先に書けないときの `detail.reason` で既に使っているので避けました。`retryable` は `false` です。
4. **`Perms` と `P` が合わない文書は断る。** どちらの値を信じるかを writer が決めないためです。コードは `ENCRYPTED_PDF`、`detail.encryption.reason` は `PERMS_MISMATCH` の案です。
5. **`preserveSignatures` の意味が広がる。** 署名の無い暗号化文書でも、`preserveSignatures: true` が「増分更新で書く」の指定になります。暗号化文書を書く道が増分更新しか無いためです。引数の名前は変えません。説明文に 1 文足します。
6. **復号の案内をやめる。** 今の `hint` は `qpdf --decrypt` を例に出しています（005）。増分で書ける文書では `preserveSignatures` を案内し、`P` が許さない文書では、復号して回避する手を案内しません（025）。増分で書けない方式（`V` 4 以下など）と、鍵を導けない文書では、今までどおり外での復号を案内します。
7. **`ensure_pdfa` を対象から外す。** PDF/A は暗号化を認めないと理解していますが、ISO 19005 の原文は確かめていません（veraPDF-corpus の 6.1.3 の検体が暗号化文書を fail にしている、という事実だけです）。確かめるまで、今までどおり断ります。
8. **`/Prev` の鎖が切れた暗号化文書は断る。** 回復読みは文書を組み直すので、鍵を持つ文書の口を使えません。`detail.encryption.reason` は `BROKEN_CHAIN` の案です。
9. **乱数。** IV は `globalThis.crypto.getRandomValues` から取ります。`SOURCE_DATE_EPOCH` での再現は、暗号化した増分では保証しません（007）。
10. **版。** 0.43.0 の案です。

## Impact

- `src/services/edit-open.ts`: 暗号化文書を、`preserveSignatures` があり増分で書けるときだけ通す。`P` の検査。
- `src/services/incremental-append.ts`: `appendUpdate`・`appendUpdateSection` に `random` を渡す。
- `src/errors.ts`: `ENCRYPTION_PERMISSION_DENIED`、`detail.encryption`。
- 8 ツールの編集の入口: 要るビットを渡す。
- `src/tools/definitions.ts`: `preserveSignatures` の説明文。
- テスト: 検体は今までどおり normativepdf の `encryptPdf`（`permissions.p` を指定）と、手で組んだ署名辞書で作る。
- 手元の確認: pyHanko の検体に 8 ツールを当て、`qpdf --check`・`pdfsig`・`verify_signatures` を足す前後で比べる。結果は record.md に書く。
- README（英・日）、CHANGELOG の `## [Unreleased]`、pdf-publish-skill の `references/error-codes.md`（別の PR）。
