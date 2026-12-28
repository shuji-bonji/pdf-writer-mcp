---
approved:
pr:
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

- output-version（ADDED 011）: 編集ツールが Info の `/ModDate` を書くとき、文書の XMP に `xmp:ModifyDate` があれば、同じ時刻に書き換える。`xmp:MetadataDate` があれば、それも同じ時刻にする。全体の書き直しでも、増分更新でも同じにする。XMP のほかの値は変えない。XMP が無い文書に `/Metadata` を作らず、`xmp:ModifyDate` の無い XMP に足さない。
- output-version（ADDED 012）: XMP を読めず日時を合わせられなかったときは、XMP を書き換えずに、`warnings` で伝える。

変えないもの: `set_metadata`・ページ操作・`ensure_pdfa` の XMP の書き方（今も同じ時刻になっている）、`/ModDate` を書く時刻（`SOURCE_DATE_EPOCH` があればその時刻）、XMP を持たない文書の出力。

増分更新では、追記する節に XMP のストリームが 1 つ増えます。

版の案: 0.45.1（patch。不具合の修正）。

## 本人が決めたこと

- **どの文書でも、`/ModDate` と XMP の両方を進める。** 認証署名（DocMDP）つきの文書への増分更新でも同じにする（2026-12-29 20:59 JST、スレッドのカード）。
  - 規格は、認証署名つきの文書で日時を進めてよいとも、いけないとも書いていない（上の「条文」）。この動きは条文の要求ではなく、writer の方針である。文書と CHANGELOG にも、そのように書く。
  - 採らなかった案: 認証署名つきの文書では `/ModDate` も XMP も進めない。XMP を持つ文書では `/ModDate` を進めない。

## 人が判断すること

おすすめの案で書きました。

1. **書き換える範囲。** おすすめ: パケットの中の `xmp:ModifyDate` と `xmp:MetadataDate` の値だけを置き換え、ほかのバイトは変えない（要素の形と属性の形の両方）。
   - 別案: `syncXmpWithInfo` でパケットを作り直す。既にある経路を使えるが、Info にあって XMP に無い値（題名など）も XMP に足されるので、日時を合わせる以上の変更になる。
2. **`xmp:ModifyDate` が無い XMP。** おすすめ: 足さない（R-14.3.4-5 は両方に書くときの要求で、pdf-constraints の CT-META-5 も両方があるときだけ見る）。
3. **`xmp:MetadataDate`。** おすすめ: 既にあるときだけ同じ時刻にする。無いときは足さない。規格に要求文は無いが、XMP のストリームを書き換えるので、メタデータの更新日時も変わるため。
4. **版。** おすすめ: patch。

1 本の PR で、仕様 → 承認 → 実装 → archive の順に進めます（AGENTS.md）。
