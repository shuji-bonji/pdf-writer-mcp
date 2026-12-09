---
spec_id: WRITER
kind: common
introduced_by: struct-parent-tree
---
# struct-parent-tree Specification

## Purpose

タグ付きの文書の構造の親ツリー（ISO 32000-2 §14.7.5.4。`/StructTreeRoot` の `/ParentTree`）を、構造木に書き足す・外すツール（`add_annotation`・`tag_form_fields`・`flatten_form`）と、しおりの行き先にする構造要素を選ぶ `add_bookmarks` が、どう読み書きするかを定めます。親ツリーが根に `/Nums` を持つ形でも `/Kids` を持つ形でも（§7.9.7）、すでにある項目を残し、条文に合わない親ツリーには書きません。数の木の読み書きは normativepdf（`src/struct/`）が行い、このサーバーは木の形を自分では読みません。

起こした範囲は親ツリーの読み書きだけです。4 つのツールのほかの振る舞いと、名前の木（`attach_file`）は、まだ起こしていません。

## Requirements

### Requirement: SPEC-WRITER-STRUCT-PARENT-TREE-001 構造木に要素を足すツールは、親ツリーの形にかかわらず、すでにある項目を残す

タグ付きの文書の構造木に要素を足すツール（`add_annotation`・`tag_form_fields`）は、構造の親ツリー（ISO 32000-2 §14.7.5.4。`/StructTreeRoot` の `/ParentTree`）が、根に `/Nums` を持つ形でも `/Kids` を持つ形でも（§7.9.7 Table 37）、すでにある項目をすべて残し、足した要素の数だけ項目を増やす（SHALL）。親ツリーの根を別のオブジェクトに置き換えず、節を増やさない（SHALL）。足した項目の鍵が葉や中間の節の `/Limits` の外にあるときは、根の手前までの `/Limits` を直す（SHALL。§7.9.6 R-7.9.6-15・R-7.9.6-16）。

#### Scenario: Kids の形の親ツリーを持つ文書に注釈を足すと、項目が 1 つ増えるだけ

- **WHEN** 親ツリーが `/Kids` の形で 5 項目（鍵 0〜4）を持つタグ付きの文書の 1 ページ目に、`add_annotation` で `alt` 付きの注釈を足す
- **THEN** 出力の親ツリーの項目は 6 件（鍵 0〜5）で、鍵 0〜4 の値は入力と同じ。根は入力と同じ番号のオブジェクトで、`/Kids` を持ち `/Nums` を持たない

#### Scenario: Nums の形の親ツリーを持つ文書に注釈を足すと、項目が 1 つ増えるだけ

- **WHEN** 親ツリーが根の `/Nums` に項目を持つタグ付きの文書に、`add_annotation` で注釈を足す
- **THEN** 出力の親ツリーの項目は入力より 1 件多く、入力にあった項目はすべて残る

#### Scenario: Kids の形の親ツリーを持つ文書のフォームにタグを付けると、ウィジェットの数だけ項目が増える

- **WHEN** 親ツリーが `/Kids` の形で、ウィジェットを 2 つ持つタグ付きの文書に `tag_form_fields` をかける
- **THEN** 出力の親ツリーの項目は入力より 2 件多く、入力にあった項目はすべて残る

### Requirement: SPEC-WRITER-STRUCT-PARENT-TREE-002 足す項目の鍵は ParentTreeNextKey から払い出し、対象の StructParent と一致させる

`add_annotation`・`tag_form_fields` は、足す項目の鍵に `/ParentTreeNextKey` の値を使い、足した後に `/ParentTreeNextKey` を「使った鍵 + 1」にする（SHALL。R-14.7.5.4-10・R-14.7.5.4-11）。`/ParentTreeNextKey` が無い文書（§14.7.2 Table 354 で Optional）では、親ツリーの最大の鍵 + 1（項目が無ければ 0）を使う（SHALL）。足した注釈・ウィジェットの `/StructParent` には、同じ鍵を書く（SHALL。R-14.7.5.4-12・R-14.7.5.4-14）。

#### Scenario: ParentTreeNextKey が無く Kids の形の文書で、すでにある鍵と重ならない鍵を使う

- **WHEN** 親ツリーが `/Kids` の形で鍵 0〜4 を持ち、`/ParentTreeNextKey` が無い文書に `add_annotation` で注釈を足す
- **THEN** 足した注釈の `/StructParent` は 5 で、親ツリーの鍵 5 の値はその注釈を指す `Annot` 要素、`/ParentTreeNextKey` は 6

#### Scenario: 注釈を 2 回足すと、鍵が 1 ずつ進む

- **WHEN** 親ツリーが `/Kids` の形のタグ付きの文書に `add_annotation` を 2 回かける
- **THEN** 2 つの注釈の `/StructParent` は連続した 2 つの整数で、`/ParentTreeNextKey` は大きいほう + 1

### Requirement: SPEC-WRITER-STRUCT-PARENT-TREE-003 親ツリーが条文に合わない文書では、構造木に書かずに断る

`add_annotation`・`tag_form_fields`・`flatten_form` は、タグ付きの文書の親ツリーが数の木として ISO 32000-2 §7.9.7 に合わないとき（読めない節、同じ節への 2 度目の参照、`/Limits` が下の鍵と合わない、鍵が昇順でない、など）、または `/ParentTreeNextKey` が整数でないか親ツリーの最大の鍵以下のとき（R-14.7.5.4-9）、出力を書かずに `INVALID_PDF` を返す（SHALL。§6.3.2.1: 書き足した部分は、既存の部分と整合していなければならない）。`error` は親ツリーを名指し、`detail.reason` は `PARENT_TREE`、`detail.anomalies` は見つけた形の種類の配列にする（SHALL）。親ツリーの項目を補ったり並べ替えたりして書き進めない（SHALL）。タグの無い文書と、`flatten_form` で `/StructParent` を持つウィジェットが無い文書には、この要求は当たらない（SHALL）。

#### Scenario: ParentTreeNextKey が最大の鍵以下の文書に注釈を足そうとすると INVALID_PDF

- **WHEN** 親ツリーが鍵 0〜4 を持ち、`/ParentTreeNextKey` が 3 のタグ付きの文書に `add_annotation` をかける
- **THEN** `code` は `INVALID_PDF`、`detail.reason` は `PARENT_TREE`、`detail.anomalies` に `next-key-not-greater` があり、出力のファイルは作られない

#### Scenario: Limits が下の鍵と合わない親ツリーの文書に注釈を足そうとすると INVALID_PDF

- **WHEN** 親ツリーの葉の `/Limits` が、その葉の鍵の範囲と合わないタグ付きの文書に `add_annotation` をかける
- **THEN** `code` は `INVALID_PDF`、`detail.anomalies` に `limits-mismatch` があり、出力のファイルは作られない

#### Scenario: タグの無い文書には今までどおり注釈を足せる

- **WHEN** 構造木の無い文書に `add_annotation` をかける
- **THEN** エラーにならず、出力に注釈がある

### Requirement: SPEC-WRITER-STRUCT-PARENT-TREE-004 フォームを焼き込むときは、親ツリーの形にかかわらず、ウィジェットの項目と Form 要素を外す

`flatten_form` は、消すウィジェットの `/StructParent` の鍵の項目を、親ツリーが `/Nums` の形でも `/Kids` の形でも外し、その項目が指していた構造要素を親の `/K` から外す（SHALL。§14.7.5.3 Table 358: OBJR の `/Obj` は必須で、指す先を消した OBJR を残せない）。ほかの項目は残す（SHALL）。項目が無くなった葉は親の `/Kids` から外し、`/Limits` を直す（SHALL）。`/ParentTreeNextKey` は変えない（SHALL。R-14.7.5.4-9）。

#### Scenario: Kids の形の親ツリーを持つ文書のフォームを焼き込むと、ウィジェットの項目だけが無くなる

- **WHEN** 親ツリーが `/Kids` の形で、`tag_form_fields` でタグを付けたウィジェットを 2 つ持つ文書に `flatten_form` をかける
- **THEN** 出力の親ツリーの項目は入力より 2 件少なく、残りの項目は入力と同じ。構造木に `Form` 要素は無く、`/ParentTreeNextKey` は入力と同じ

### Requirement: SPEC-WRITER-STRUCT-PARENT-TREE-005 しおりの行き先にする構造要素は、親ツリーを Limits に従って引いて選ぶ

`add_bookmarks` が PDF/UA-2 の文書で structure destination（ISO 32000-2 §12.3.2.3）の要素を選ぶとき、ページの `/StructParents` の鍵を、親ツリーの `/Limits` に従って引く（SHALL。§7.9.7 Table 37）。引けなかったとき（項目が無い、親ツリーが読めない、`/Limits` の範囲に鍵が入らない）は、エラーにせず、今までどおりページを指す行き先だけを書く（SHALL。SPEC-WRITER-PDFUA2-006）。

#### Scenario: Kids の形の親ツリーを持つ PDF/UA-2 の文書で、しおりが構造要素を指す

- **WHEN** 親ツリーが `/Kids` の形の PDF/UA-2 の文書に `add_bookmarks` でしおりを足す
- **THEN** しおりの `/A` の `/SD` の先頭は、そのページの内容を持つ構造要素への参照

#### Scenario: ページの鍵が親ツリーに無い文書では、しおりはページを指す

- **WHEN** ページの `/StructParents` の鍵が親ツリーに無い PDF/UA-2 の文書に `add_bookmarks` でしおりを足す
- **THEN** エラーにならず、しおりに `/SD` は無く、行き先の先頭はページへの参照
