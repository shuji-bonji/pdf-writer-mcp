---
approved: 2026-12-10
pr: 53
implementation: required
targets: [attach-file]
---

# Proposal

`attach_file` が `/EmbeddedFiles` の名前の木（ISO 32000-2 §7.9.6）を読み書きする所を、normativepdf 0.12.0 の名前の木の関数に乗り換えます。根が `/Kids` の形の文書で、条文に合わない木を書いている不具合を直します。normativepdf の ADR-0011 の決定 6 の 1 段目の、pdf-writer-mcp の側の 2 つ目です（1 つ目は親ツリー。#41、0.32.0）。

## Why

`src/services/attachment-cos.ts` の `embeddedFileNames` は、名前の木の根の `/Names` しか読みません。`attachFile` は、読めた項目に新しい項目を足し、解いた後の JavaScript の文字列の順に並べ直して、根の `/Names` に書きます。

### 根が `/Kids` の形の文書で起きること（2026-12-10 に測った。pdf-writer-mcp 0.32.0）

pdf-writer-mcp で `invoice.xml` を添付した PDF の `/EmbeddedFiles` を、pikepdf で「根 `/Kids` → 葉 1 つ（`/Limits`・`/Names`）」の形に組み直した検体で測りました。

| 操作 | 0.32.0 の結果 |
| --- | --- |
| `zzz.xml` を添付 | 成功を返す。出力の根は `/Kids` と `/Names` の両方を持つ（R-7.9.6-6 は、根がどちらか一方を持つと定めている） |
| 同じ出力を pikepdf 10.16.0 で引く | `'invoice.xml' in NameTree` は False、`'zzz.xml' in NameTree` は True。元の添付が名前で引けなくなる |
| 結果の `attachments` | `["zzz.xml"]`。元の `invoice.xml` が入らない |
| 葉にある名前と同じ `invoice.xml` を添付 | 成功を返す。木に `invoice.xml` の鍵が 2 つできる |
| `qpdf --check` | 終了コード 0（この形を検出しない） |
| normativepdf 0.12.0 の `readNameTree` | `kids-and-entries`・`ranges-overlap` を記録する |

`attach_file` は成功を返すので、呼び出し側はこの出力を正しいものとして扱います。

### 符号化の混ざった名前

0.32.0 は、解いた後の順に並べるので、`invoice.xml` と `2026請求書.pdf` を添付した木は qpdf・PDFium の読み方に合っています。normativepdf 0.12.0 で、同じ順を扱える `compareNameTreeKeysAsText` が入ったので、この並びを保ったまま乗り換えられます（normativepdf #13）。

### コーパスでの出方

コーパス 2,914 件のうち `/EmbeddedFiles` の名前の木を持つ文書の、根の形の内訳は、この提案では数え直していません（`/Kids` の形は、Isartor test suite manual.pdf が 1 件あることを 2026-12-09 に確かめています）。実装の段階で数えて record.md に書きます。

## What Changes

- `attachFile` と `listEmbeddedFiles` が、normativepdf の `readNameTree`・`insertIntoNameTree` を使う。比べ方は `compareNameTreeKeysAsText`
- 木を読んで条文に合わない形が記録されたら、`INVALID_PDF`（`detail.reason: 'NAME_TREE'`）で断る
- `package.json` の normativepdf を 0.12.0 に上げる

### 変わる振る舞い

| 場面 | 0.32.0 | この変更の後 |
| --- | --- | --- |
| 根が `/Kids` の形の文書に添付 | 根に `/Names` を足す（条文に合わない木になる） | 葉に 1 項目足す。根は `/Kids` のまま |
| 結果の `attachments` | 根の `/Names` にある名前だけ | 木のすべての葉にある名前 |
| 葉にある名前と同じ名前 | 成功を返す | `INVALID_ARGUMENT` |
| 条文に合わない木（鍵が昇順でない、根が `/Kids` と `/Names` の両方を持つ、`/Limits` が合わない、など） | 根の `/Names` を並べ直して書く | `INVALID_PDF`（`detail.reason: 'NAME_TREE'`）で断る |
| すでにある項目 | 全項目を並べ直して書き直す | 触らない。新しい 1 項目を足すだけ |
| 並びの基準 | 解いた後の JavaScript の文字列の順（UTF-16 の符号単位の順） | 解いた後の Unicode の符号位置の順 |
| ASCII でない名前の鍵の書き方 | 16 進文字列（`<FEFF…>`） | リテラル文字列（バイト列は同じ。normativepdf の `insertIntoNameTree` がリテラルで書く） |

断るようになる文書が 2 種類あります。

1. **0.32.0 までの `attach_file` が、根が `/Kids` の形の文書に添付して書いた PDF**（根が `/Kids` と `/Names` の両方を持つ）。この変更の後は、`INVALID_PDF` になります。直すには、元の PDF から添付をやり直します。
2. **0.32.0 までが書いた木のうち、同じ位置に U+E000〜U+FFFF の文字と BMP の外の文字（絵文字など）が来る 2 つの名前を持つもの。** 2 つの順が逆になるのはこの場合だけで、`keys-not-ascending` で断ります。

### 変わらない振る舞い

- 根が `/Names` の形で、すべての名前が ASCII の文書への添付。出力のバイト列が 0.32.0 と同じであることを、`SOURCE_DATE_EPOCH` を固定した A/B で確かめます
- 新しい鍵の符号化（ASCII だけの名前はそのままのバイト列、それ以外は `FE FF` で始まる UTF-16BE）
- ファイル指定辞書・埋め込みファイルストリーム・`/AF` の書き方、`relationship` の警告、大きさの上限
- `tools/list` の `attach_file` の `inputSchema`（`registry.test.ts`）

### 対象外

- `src/services/doc-level.ts` の `nameTreeLeaves`（ページを写す 5 ツールと `named-links.ts` が使う、読むだけの関数）の乗り換え。「人が判断すること」の 5
- 葉を分けること（normativepdf は葉を分けません。項目は、すでにある葉に足します）
- 条文に合わない木を直すこと
- `attach_file` のほかの振る舞いの初版起こし（下の Capabilities）

## Capabilities

- `attach-file`（新規。kind: tool。ADDED: 001〜004）

起こすのは、名前の木の読み書きの 4 つの要求だけです。`attach_file` のほかの振る舞い（`/AF`・`/Params` の日時・MIME 型・`relationship`・`preserveSignatures`）は、`tests/attachment.test.ts` にテストがありますが、この変更では仕様に起こしません。正本の Purpose に、起こした範囲を書きます。

## エラーの形

```json
{
  "code": "INVALID_PDF",
  "error": "The /EmbeddedFiles name tree departs from ISO 32000-2 §7.9.6 in 2 place(s) …",
  "hint": "…",
  "detail": { "reason": "NAME_TREE", "anomalies": ["kids-and-entries", "ranges-overlap"], "cause": "…" }
}
```

`detail.reason` に `NAME_TREE` を足します（`src/errors.ts` の `ErrorDetail.reason`）。形は 0.32.0 の `PARENT_TREE` と同じです。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| ATTACH-FILE-001〜004 | `tests/attach-file-name-tree.test.ts`（新規）。検体は、`attach_file` で書いた PDF の `/EmbeddedFiles` を normativepdf で組み直して作る（`/Kids` の形、根が両方を持つ形、逆順、UTF-16BE の `A`、空の辞書）。読み戻しは normativepdf の `readNameTree` と、木の辞書を直接見ることの両方で行う。日本語の名前は描画しないので、フォント無しの `npm test` で通る。**実装の前に落ちることを確かめる**（001 の 1 つ目、003 の 1 つ目、004 の 2 つは、0.32.0 で落ちる見込み。002 と 003 の 2 つ目は 0.32.0 でも通る見込みで、実装を逆にして落ちることを確かめる） |
| 変わらないこと | 既存のテスト全件（`TEST_FONT_PATH` あり・なしの両方）。`tests/attachment.test.ts` の期待値は変えない。0.32.0 の dist とこの変更の dist で、ASCII の名前を 1 つ・2 つ・3 つ添付した出力のバイト列が同じ |
| 独立した実装 | pikepdf 10.16.0 / qpdf 11.9.0 を手元で使う（CI には入れない）。(1) `/Kids` の形の検体に添付した出力で、`key in NameTree` が元の名前と新しい名前の両方で True。(2) `invoice.xml`・`2026請求書.pdf`・`aaa.xml` を順に添付した出力で、3 つとも True。(3) どちらも `qpdf --check` が終了コード 0 |
| 公開の後 | `npx` で公開版を別のフォルダーに入れ、(1) を繰り返す |
| CI の一覧 | typecheck・test・lint・`openspec validate --all`（警告の件数も読む）・`spec-ids check` |

## 仕様の確認

pdf-spec-mcp（`iso32000-2`）で読んだ節です。この提案のために読み直した節はありません。

| 節 | 要点 | 読んだ日 |
| --- | --- | --- |
| §7.9.6（R-7.9.6-1〜21、Table 36） | 根は `/Kids` か `/Names` のどちらか一方を持つ（-6）。鍵は昇順（-9）、前方一致なら短いほうが先（-10）、符号化は一貫していればよい（-11）、等しいかどうかはバイトごと（-12）。葉の範囲は重ならない（-13）。`/Limits` は下の鍵の最小と最大（-15・-16） | 2026-12-09 |
| §7.7.4 Table 32 | `/EmbeddedFiles` は、名前とファイル指定を対応づける名前の木 | 2026-12-09 |
| §7.9.2.2.1 | テキスト文字列の 3 つの符号化 | 2026-12-10 |
| §6.3.2.1 | 条文に合わない入力に対する書き手の振る舞い（normativepdf ADR-0011 の「記録が残った木には書かない」の根拠） | 2026-12-07 |

## 人が判断すること

### 1. 並びの基準を、符号位置の順に変える

案は、変えることです（ATTACH-FILE-002）。qpdf と同じ順になり、normativepdf が用意した比べ方をそのまま使えます。0.32.0 までの JavaScript の文字列の順と違うのは、U+E000〜U+FFFF の文字と BMP の外の文字の前後だけです。

別の案: pdf-writer-mcp の中に UTF-16 の符号単位の順の比べ方を書いて、今の並びを保つ。0.32.0 までが書いた木を 1 つも断らずに済みますが、qpdf の順とは、上の場合に食い違います。

### 2. 解いた結果が同じでバイト列の違う名前を、同じ名前として断る

案は、断ることです（ATTACH-FILE-003。0.32.0 と同じ判定を、すべての葉に広げます）。normativepdf はこの 2 つを別の鍵として足せますが、qpdf と PDFium は区別しないので、足すと名前で引けない添付ができます。

### 3. 条文に合わない木を断る

案は、断ることです（ATTACH-FILE-004。親ツリーの STRUCT-PARENT-TREE-005 と同じ扱い）。0.32.0 は、根の `/Names` を並べ直して書いていました。

断る種類は、normativepdf が記録するすべてです。順序のほか、`/Limits` が合わない、葉が `/Limits` を持たない、なども含みます。ほかの書き手が作った木で、名前では引けるのに断られるものが出る可能性があります。コーパスの名前の木 183 件では、記録は「根が空の辞書」の 9 件だけでした（うち `/EmbeddedFiles` は 6 件。これは断りません）。

別の案: 鍵の順だけを断り、`/Limits` などの記録は警告にして足す。normativepdf の `insertIntoNameTree` は、記録のある木に足しません（STRUCT-011）。この案を取るには、pdf-writer-mcp が自分で木を書くことになり、乗り換えの意味が薄れます。

### 4. 0.32.0 までが書いた、根が `/Kids` と `/Names` の両方を持つ PDF を直す道具を用意するか

案は、用意しないことです。この形は、根が `/Kids` の形の文書に 0.32.0 までの `attach_file` をかけたときだけできます。エラーの `hint` に、元の PDF から添付をやり直すことを書きます。CHANGELOG に、この不具合と、どの版から直ったかを書きます。

### 5. `nameTreeLeaves`（`doc-level.ts`）を、この変更に入れるか

案は、入れないことです。`nameTreeLeaves` は読むだけで、`/Kids` を辿り、同じ参照を 2 度読みません。乗り換えると、`readNameTree` が鍵をバイト列で返すので、ページを写す 5 ツールが出力に書く鍵の書き方（16 進かリテラルか）が変わり、出力のバイト列が変わります。直す不具合が分かっていないので、別の変更にします。

違いとして分かっているのは、深さの上限が無いこと（normativepdf は 256 段）と、読めなかった参照を区別しないことです。

### 6. 起こす仕様の範囲

案は、名前の木の 4 つの要求だけを、新しい capability `attach-file`（kind: tool）に起こすことです。`attach_file` の全体の初版起こしは、別の `spec-init/attach-file` にします。

別の案: 親ツリーと同じく kind: common の capability（`embedded-files-name-tree` など）にする。名前の木を書くツールは `attach_file` だけなので、tool にしています。

### 7. 版

案は 0.33.0（minor）です。不具合の修正ですが、成功していた呼び出しの一部が `INVALID_PDF`・`INVALID_ARGUMENT` に変わり、`detail.reason` の値が 1 つ増えます。

### 8. PR の切り方

PR は 1 本（`feat/attach-file-name-tree`。提案 → 承認 → 受入テスト → 実装 → archive）。Issue は立てていません。立てる場合は、「根が `/Kids` の形の `/EmbeddedFiles` に添付すると、根が `/Kids` と `/Names` の両方を持つ」を題にします。
