---
approved: 2026-12-11
pr: 57
implementation: required
targets: [rewrite-xref-form]
---

# Proposal

ハイブリッド参照（ISO 32000-2 §7.5.8.4）の PDF を、ファイル全体を書き直すツールで編集できるようにします（#54）。出力は、相互参照テーブルで、オブジェクトストリームを使わない形にします。

## Why

最後の相互参照節が相互参照テーブルで、圧縮オブジェクト（オブジェクトストリームの中のオブジェクト。§7.5.7）を持つ PDF は、全体を書き直す編集がすべて `INVALID_PDF` になります。

```
Cannot rewrite "<入力>" into "<出力>": object streams require a cross-reference stream to address them (§7.5.7 NOTE 3); pass xref: "stream"
hint: An object in the source file could not be read back, so the file cannot be rewritten.
```

入力は条文に沿った形で、読めないオブジェクトはありません。`hint` は起きていることと合っておらず、`pass xref: "stream"` は normativepdf の `writeFile` の引数で、MCP のツールの引数ではありません。呼び出し側には次の手がありません。

### 測ったこと（2026-12-11。pdf-writer-mcp 0.33.0 の main `f57d66a`、normativepdf 0.12.0）

検体は 4 つです。`hybrid` は veraPDF-corpus の `Isartor test files/doc/Isartor test suite manual.pdf`（`%PDF-1.4`、線形化、最後の trailer に `/XRefStm 1918`、`/Type /ObjStm` が 5 つ、圧縮オブジェクト 408 個、20 ページ）。`mixed` は、`qpdf --object-streams=generate` で作った相互参照ストリームの文書の後ろに、相互参照テーブルの節（`/Prev` が相互参照ストリームを指し、`/XRefStm` は無い）を手で追記したもの（`qpdf --check` は終了コード 0）。`stream`・`table` は対照です。

| ツール | `hybrid` | `mixed` | `stream` | `table` |
| --- | --- | --- | --- | --- |
| `set_metadata`・`rotate_pages`・`add_bookmarks`・`add_annotation`・`attach_file`・`add_watermark`・`stamp_page_numbers`・`ensure_tagged`・`ensure_pdfa`（`pdfa-3b`） | 9 つとも上の `INVALID_PDF` | 9 つとも上の `INVALID_PDF` | 成功（ストリーム + ObjStm）※ | 成功（テーブル）※ |
| `extract_pages`・`delete_pages`・`merge_pdfs` | 成功（テーブル、ObjStm なし） | 成功（テーブル、ObjStm なし） | 成功（テーブル、ObjStm なし） | 成功（テーブル） |
| `set_metadata` + `preserveSignatures: true` | 成功（テーブルの節を追記） | 成功（テーブルの節を追記） | 成功（ストリームの節を追記） | 成功 |

※ `add_annotation` は `hybrid`・`mixed` でだけ測りました。`fill_form`・`flatten_form`・`tag_form_fields` は、フォームを持つこの形の検体が無いので測っていません（同じ `saveOpened` を通ります）。

#54 の「測っていないこと」のうち、`mixed` の形と、`saveOpened` を通るほかのツールは、これで測れました。

### 原因

`src/services/edit-open.ts` の `readSourceForm` は、出力の形を 2 つの独立した観測で決めます。

- `xref`: 最後の節の辞書が `/Type /XRef` なら `stream`、そうでなければ `table`
- `objectStreams`: 圧縮オブジェクトの項目が 1 つでもあれば `true`

最後の節がテーブルで圧縮オブジェクトがある入力では `{ xref: 'table', objectStreams: true }` になります。`saveOpened` がこの組を `editor.save` に渡し、normativepdf の `writeFile` が `RangeError` で断ります（オブジェクトストリームの中のオブジェクトは、相互参照ストリームでしか指せない。§7.5.7 NOTE 3）。`saveOpened` はこの例外を「オブジェクトが読めない」場合の `hint` で包みます。

ページを写すツール（`extract_pages` など）は、新しい文書に写して `save()` を引数なしで呼ぶので、入力の形に関係なくテーブルで書きます。だからこの入力でも成功します。

### コーパスでの出方

normativepdf のコーパス 2,914 件（読めたのは 2,899 件）のうち、この形は 1 件です（#54 の本文。2026-12-10 に測った値で、測り直していません）。

## What Changes

`readSourceForm` が、オブジェクトストリームを使うかどうかを、最後の節が相互参照ストリームのときにだけ `true` にします。最後の節がテーブルの入力は、テーブルで、オブジェクトストリームを使わずに書きます。あわせて、全体を書き直す編集の出力の形を、新しい capability `rewrite-xref-form`（`kind: common`）に起こします。

### 変わる振る舞い

| 入力 | 0.33.0 | この変更の後 |
| --- | --- | --- |
| 最後の節がテーブルで、圧縮オブジェクトがある（`hybrid`・`mixed`） | `INVALID_PDF` | 成功。出力は相互参照テーブルで、`/XRefStm`・`/Type /XRef`・`/Type /ObjStm` が無い。ヘッダーの版は入力のまま |

試しに `readSourceForm` をこの形に変えた dist で測った結果です（変更はコミットしていません）。

- `hybrid`: 上の 9 つのツールがすべて成功。9 つの出力は `qpdf --check` が終了コード 0、ヘッダーは `%PDF-1.4`。pikepdf 10.16.0 で開いた 4 つ（`set_metadata`・`rotate_pages`・`attach_file`・`ensure_tagged`）は 20 ページ。`attach_file` の出力は、名前の木から `Press Quality.joboptions` と `zzz.xml` の 2 つが引ける
- `mixed`: 同じ 9 つが成功。`qpdf --check` は終了コード 0
- `stream`・`table`: 出力の形とバイト数は、変更の前と同じ
- `npm test`（フォントなし）は 565 passed・56 skipped で、変更の前と同じ

大きさは、`hybrid`（249,730 バイト）に対して、テーブルで ObjStm なしが 277,528 バイト（+11%）、相互参照ストリームと ObjStm が 262,842 バイト（+5%）です（どちらも normativepdf の `save` を直接呼んだ値。入力は線形化されていて、書き直すと線形化は外れます）。

### 変わらない振る舞い

- 最後の節が相互参照ストリームの入力（ストリーム + ObjStm で書く）と、テーブルだけの入力（テーブルで書く）
- `preserveSignatures: true`（増分更新）。最後の節と同じ形の節を追記します。`hybrid`・`mixed` でも、今のまま成功します
- ページを写すツール（`merge_pdfs`・`split_pdf`・`extract_pages`・`delete_pages`・`reorder_pages`）。入力の形に関係なくテーブルで書きます
- ヘッダーの版（`output-version` の原則「編集の出力は入力の版のまま」）
- `tools/list` の応答

### 対象外

- **ハイブリッド参照の形で書くこと。** normativepdf の `writeFile` に無く、足す理由もありません（§7.5.8.4 は、PDF 1.5 より前の読み手のための形です）
- **ページを写すツールが、相互参照ストリームの入力もテーブルで書くこと。** 「全体を書き直す編集は入力の形を保つ」と揃っていませんが、新しい文書を作るツールなので、別の話として残します
- **`saveOpened` の `hint` の出し分け。** normativepdf の例外をすべて「オブジェクトが読めない」と書く点は、この変更の後も残ります（「人が判断すること」4）
- **線形化（Annex F）を保つこと。** 全体を書き直すと、今も外れます

## Capabilities

### New Capabilities

- `rewrite-xref-form`（`kind: common`）: SPEC-WRITER-REWRITE-XREF-FORM-001・002

### Modified Capabilities

なし。

## 受入テスト

`tests/rewrite-xref-form.test.ts` を足します。検体はテストの中で組みます（コーパスは CI にありません）。

- `hybrid` にあたる検体: §7.5.8.4 の例の形（主の相互参照テーブル・オブジェクトストリーム・相互参照ストリーム・`/XRefStm` を持つ更新のテーブル）を、`tests/helpers/` の関数でバイト列として組む。組んだ検体が、`qpdf --check` で終了コード 0 になることを、手元で 1 回確かめる（CI に qpdf はありません）
- `mixed` にあたる検体: normativepdf で相互参照ストリーム + ObjStm の文書を書き、その後ろに相互参照テーブルの節を追記する
- 実装の前に、002 の 3 つの Scenario が `INVALID_PDF` で落ち、001 の 2 つが通ることを確かめる
- 実装を逆にして（`objectStreams` を元の決め方に戻す）、002 が落ちることを確かめる

## 仕様の確認

pdf-spec-mcp（`iso32000-2`）で読みました（2026-12-11）。

| 節 | 読んだこと |
| --- | --- |
| §7.5.8.4（全文） | ハイブリッド参照のファイルは、PDF 1.5 より前の読み手が読めるようにした形である。trailer は Table 19 の `XRefStm`（Optional）を持てる。読み手は、テーブルの節に無いオブジェクトを、`Prev` の前に `XRefStm` のストリームから探す（shall） |
| §7.5.7（全文） | NOTE 3: 圧縮オブジェクトを使うには PDF 1.5 の読み手が要る。ただし、PDF 1.4 の読み手が無視できる形で格納できる。「A PDF writer determines which objects, if any, to store in object streams.」（書き手が決めてよい） |
| §7.5.8.1（要求の一覧） | R-7.5.8.1-3: 相互参照ストリームだけを使うファイル（ハイブリッド参照でないファイル）は、`xref` と `trailer` のキーワードを使わない（shall）。相互参照ストリームの文書にテーブルの節を追記した形（`mixed`）を、認める文も禁じる文も、読んだ範囲にありませんでした |
| §7.5.2（要求の一覧） | ヘッダーの版の形。相互参照ストリームやオブジェクトストリームを使う文書のヘッダーを 1.5 以上にせよ、という文は、読んだ範囲にありませんでした |

**ISO 19005（PDF/A）は pdf-spec-mcp のコーパスに無く、条文を引けません**（`list_specs` の `coverage.gaps`）。代わりに veraPDF 1.30.0（pdf-verify-mcp の `validate_conformance`、`flavour: "pdfa-1b"`、`engine: "verapdf"`）で測りました。

| 文書 | 失敗した規則 | 「ISO 19005-1:2005 6.1.4-3 Xref streams shall not be used」 |
| --- | ---: | --- |
| `hybrid`（入力） | 10 | 失敗 |
| テーブルで ObjStm なしに書き直したもの | 9 | 通る（ほかの 9 つは入力と同じ規則） |
| 相互参照ストリーム + ObjStm で書き直したもの | 10 | 失敗 |

この検体は XMP に `pdfaid` を持たず、PDF/A を名乗っていません。上の表は「どちらの形が PDF/A-1 の検査項目を増やさないか」を見るためのものです。

## 人が判断すること

### 1. 出力の形

| 案 | 中身 | 良い点 | 悪い点 |
| --- | --- | --- | --- |
| **A（案）** | 相互参照テーブルで、オブジェクトストリームなし | 最後の節の形（テーブル）を保つ。PDF 1.5 より前の読み手が、すべてのオブジェクトを読める（ハイブリッド参照が目指した性質より広い）。`%PDF-1.4` のヘッダーのまま、1.5 の機能を使わない文書になる。veraPDF の PDF/A-1 の 6.1.4-3 が通る。ページを写すツールの出力と同じ形 | `hybrid` で +11% 大きくなる（B は +5%） |
| B | 相互参照ストリームとオブジェクトストリーム | 小さい | `%PDF-1.4` のヘッダーのまま、1.4 の読み手がまったく読めない文書になる。版を上げるなら `output-version` の原則（編集は版を変えない）に反する。veraPDF の 6.1.4-3 は失敗のまま |
| C | 断る（エラーの文と `hint` だけ直す） | 形を変えない | 呼び出し側の次の手が `preserveSignatures: true` しか無い。署名の無い文書にそれを案内するのは筋が違う |

A では、圧縮オブジェクトという性質が出力から無くなります。`edit-open.ts` の注記は「相互参照ストリームの文書を古典テーブルで書き戻すと…圧縮オブジェクトを使えるという性質を黙って落とす」ことを避ける、と書いています。A はこの方針を「最後の節がテーブルの文書」には当てない、という判断です。

### 2. 圧縮を解いたことを、結果で伝えるか

案: 伝えません。warnings に書いても、呼び出し側（LLM）の次の手がありません。ページを写すツールも、同じことを伝えていません。伝える場合は、`warnings` に 1 文（入力がハイブリッド参照で、出力は相互参照テーブルにした）を足し、002 に要求を足します。

### 3. capability の名前と範囲

案: `rewrite-xref-form`（`kind: common`）。起こすのは、全体を書き直す編集の出力の形（001）と、この変更の振る舞い（002）だけです。増分更新の節の形と、ページを写すツールの形は、起こしません。

### 4. `saveOpened` の `hint`

この変更の後、`saveOpened` が自分で渡す引数から、この `RangeError` は出なくなります。`hint` の出し分け（normativepdf の例外の型で「入力が読めない」と「書き方の組み合わせが合わない」を分ける）は、案では入れません。入れる場合は `common-errors` に要求を足す別の変更にします。

### 5. 版

案: 0.33.1（patch）。エラーだった入力が成功するようになる変更で、成功していた入力の出力は変わりません。

### 6. PR の切り方

案: 1 本（`fix/hybrid-reference-rewrite`）。提案 → 承認 → 受入テスト → 実装 → archive。PR の本文には、#54 の本文と照らし合わせてから `Closes #54` を書きます（#54 の「決めること」3 つのうち、3 の `hint` は上の 4 のとおり入れないので、その旨を #54 に書いてから閉じます）。
