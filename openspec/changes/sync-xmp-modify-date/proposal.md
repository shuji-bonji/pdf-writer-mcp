---
approved: 2026-12-29
pr: 109
implementation: required
targets: [output-version]
---

# Proposal

## Why

XMP を持つ文書に編集ツールを掛けると、Info の `/ModDate` は今の時刻になり、XMP の `xmp:ModifyDate` は前のまま残ります（#101。Grok Build の試用の所見 G-11）。出力は pdf-reader-mcp の `get_metadata` で `metadataConflicts` に `modificationDate` が載り、pdf-verify-mcp の `validate_clauses` で CT-META-5（R-14.3.4-5）が fail になります。

main（0.43.2）をビルドし、`SOURCE_DATE_EPOCH` を 100 秒進めて測りました。入力は `create_markdown_pdf`（`tagged: true`）の出力です。

| ツール | 全体の書き直し | `preserveSignatures: true` |
| --- | --- | --- |
| `set_metadata`・`ensure_pdfa` | 同じ時刻 | 同じ時刻 |
| `add_bookmarks`・`stamp_page_numbers`・`add_watermark`・`ensure_tagged` | 食い違う | 食い違う |

`src/services/output-edited.ts` の `saveOpened` と `incremental-append.ts` の `appendOpened` は、どのツールでも `touchModDate` で `/ModDate` を書きます。XMP を合わせるのは `set_metadata`・ページ操作・`ensure_pdfa` の経路だけです。`add_annotation`・`attach_file`・`tag_form_fields`・`fill_form`・`flatten_form` も同じ出口を通るので、同じ結果になります（この 5 つは今回測っていません。Grok の試用では食い違いが出ています）。

### 条文（2026-12-29 に pdf-spec-mcp 0.15.0・iso32000-2 で確認）

- R-14.3.4-5（§14.3.4、shall、主語は a PDF processor）: 最新の変更の日時を書くとき、Info とメタデータストリームの両方を書くなら、完全に等価にする。
- 文書を変更したときに `ModDate`・`xmp:ModifyDate` を進める義務は、§14.3.3・§14.3.4・§14.5 のどこにも無い。`ModDate` は catalog に `PieceInfo` があるときだけ必須（Table 349）。
- R-14.3.4-3（should）の「既にある食い違いは変えずに残す」は作成日時だけの規則で、更新日時に同じ文は無い。
- `xmp:MetadataDate` についての要求文は無い。
- Table 257（§12.8.2.2.2。認証署名が許す変更）は、Info・`ModDate`・メタデータ・XMP に触れていない。許す変更を列挙し、ほかの変更は署名を無効にする（shall）と書く。例外として明記があるのは DSS と文書タイムスタンプだけである。日時の更新が「ほかの変更」に当たるかどうかは、規格に書いていない。

確認の記録は、プロジェクトの共有フォルダの `trials/2026-12-29/writer-101-docmdp/spec-reading-2026-12-29.md` にあります。

### 認証署名つきの文書での判定（実測）

pyHanko 0.38.2 で認証署名（P=1・2・3）と承認署名を付けた検体に、増分で「進めない」「`/ModDate` だけ」「両方」の 3 通りを作り、pdf-verify-mcp 0.48.1 の `verify_integrity`・`evaluate_policy` と、pyHanko の検証で比べました。**3 通りで、どの判定も同じでした。** verify は Info と XMP の変更をどちらも `housekeeping` に分類し、pyHanko はどちらも `LTA_UPDATES` の範囲で許します。Acrobat は確かめていません。検体と結果は、同じフォルダの `README.md` にあります。

writer が認証署名つきの文書に増分で書けるのは、P=3 への `add_annotation` だけです（ほかは `assertDocMdpAllows` が断ります）。

## What Changes

- output-version（ADDED 011）: 編集ツールが Info の `/ModDate` を書くとき、文書に XMP があれば、`xmp:ModifyDate` を同じ時刻にする。`xmp:ModifyDate` が無い XMP には足す。`xmp:MetadataDate` は、既にあるときだけ同じ時刻にする。全体の書き直しでも、増分更新でも同じにする。XMP のほかの値は変えない。XMP が無い文書に `/Metadata` は作らない。
- output-version（ADDED 012）: XMP を読めず日時を合わせられなかったときは、XMP を書き換えずに、`warnings` で伝える。
- output-version（ADDED 013）: PDF/A-4 を宣言していて catalog に `/PieceInfo` が無い文書では、Info 辞書を作らず、更新日時は `xmp:ModifyDate` だけに書く（#110）。

変えないもの: `set_metadata`・ページ操作・`ensure_pdfa` の XMP の書き方（今も同じ時刻になっている）、`/ModDate` を書く時刻（`SOURCE_DATE_EPOCH` があればその時刻）、XMP を持たない文書の出力。

増分更新では、追記する節に XMP のストリームが 1 つ増えます。

版の案: 0.45.1（patch。不具合の修正）。

## 本人が決めたこと

- **どの文書でも、`/ModDate` と XMP の両方を進める。** 認証署名（DocMDP）つきの文書への増分更新でも同じにする（2026-12-29 20:59 JST、スレッドのカード）。
  - 規格は、認証署名つきの文書で日時を進めてよいとも、いけないとも書いていない（上の「条文」）。この動きは条文の要求ではなく、writer の方針である。文書と CHANGELOG にも、そのように書く。
  - 採らなかった案: 認証署名つきの文書では `/ModDate` も XMP も進めない。XMP を持つ文書では `/ModDate` を進めない。

### `xmp:ModifyDate`・`xmp:MetadataDate` は必須か（2026-12-29 に確認）

本人の問い「無いものは、新たに出力するとき、仕様としてあるべきか、任意か」への答えです。

| 規格 | `xmp:ModifyDate` | `xmp:MetadataDate` | 根拠の種類 |
| --- | --- | --- | --- |
| ISO 32000-2 | 任意。`/ModDate` も任意（`PieceInfo` があるときだけ必須）。両方に書くなら等価（R-14.3.4-5） | 要求文なし | 原文（pdf-spec-mcp） |
| PDF/A-1（ISO 19005-1） | Info に `ModDate` があれば、XMP の `xmp:ModifyDate` と等価であること（veraPDF の規則 `6.7.3-8`）。値が違うと不適合。XMP に無いだけなら veraPDF は通す | 規則なし | veraPDF 1.28.2 の規則の文と実測。原文は未読 |
| PDF/A-2・PDF/A-3 | 規則なし。無くても、値が違っても適合 | 規則なし | veraPDF 1.28.2 の実測。原文は未読 |
| PDF/A-4 | 規則なし。Info 辞書そのものを持てない（`6.1.3-4`。`PieceInfo` があるときを除く） | 規則なし | 同上 |
| XMP（ISO 16684-1） | 読んでいない（pdf-spec-mcp の対象外） | 読んでいない | — |

実測は、writer の `ensure_pdfa` の出力から `xmp:ModifyDate` を除いたもの・`/ModDate` だけを進めたもの・`/ModDate` を除いたものを作り、veraPDF の `1b`・`2b`・`3b`・`4` で比べました（PDF/A-1 は `pdfaid:part` を 1 に書き換えた検体で、日時と関係のない規則 3 つが落ちます。比べたのは変種の間の差です）。

- **必須とする規格は、確かめた範囲にありません。** どちらの項目も任意です。
- `/ModDate` だけを進める今の動きは、PDF/A-1 の文書を不適合にします（`6.7.3-8`）。#101 の修正で解消します。
- writer が新しく作る XMP（`create_*` の `tagged: true`、`ensure_pdfa`、`set_metadata`）は、いつも `xmp:CreateDate` と `xmp:ModifyDate` を書きます。`xmp:MetadataDate` は、入力の XMP が持っていたときだけ書きます。タグの無い `create_*` の出力は XMP を持ちません。

## 人が判断すること

おすすめの案で書きました。

1. **`xmp:ModifyDate` が無い XMP。** おすすめ: **足す**（前の版の提案「足さない」から変えました）。
   - 理由: 任意の項目ですが、writer が `/ModDate` を書く以上、XMP を持つ文書では両方がそろって同じ時刻になる、という 1 つの規則にできます。writer 自身が作る XMP はいつも `xmp:ModifyDate` を持つので、それとも揃います。PDF/A-1 の規則の文（Info の項目と XMP の項目が等価）にも、項目が無い状態より合います。
   - 足し方: `</rdf:RDF>` の直前に、`xmlns:xmp` を宣言した `rdf:Description` を 1 つ足す。既にある要素は書き換えない。`</rdf:RDF>` が見つからないときは 012 の警告にする。
   - 別案: 足さない。XMP への変更は最小になるが、`/ModDate` だけが進み、XMP に更新日時が無い文書が残る。
2. **`xmp:MetadataDate` が無い XMP。** おすすめ: 足さない。確かめた範囲に、この項目を求める規格も規則もありません。既にあるときだけ同じ時刻にします。
3. **書き換える範囲。** おすすめ: パケットの中の `xmp:ModifyDate` と `xmp:MetadataDate` の値だけを置き換え、ほかのバイトは変えない（要素の形と属性の形の両方）。
   - 別案: `syncXmpWithInfo` でパケットを作り直す。Info にあって XMP に無い値（題名など）も XMP に足されるので、日時を合わせる以上の変更になる。
4. **XMP の無い文書。** おすすめ: `/Metadata` を作らない（今までどおり `/ModDate` だけを書く）。ISO 32000-2 では `/Metadata` は任意で、PDF/A の文書は必ず XMP を持つので、PDF/A への影響はありません。
5. **PDF/A-4 の文書（013）。** おすすめ: Info を作らず、XMP だけを進める。#110 を一緒に直します。
6. **版。** おすすめ: patch。

1 本の PR で、仕様 → 承認 → 実装 → archive の順に進めます（AGENTS.md）。
