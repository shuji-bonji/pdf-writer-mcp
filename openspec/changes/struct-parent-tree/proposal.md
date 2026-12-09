---
approved: 2026-12-10
pr: 52
implementation: required
targets: [struct-parent-tree]
---

# Proposal

構造の親ツリー（ISO 32000-2 §14.7.5.4）を読み書きする 3 か所を、normativepdf 0.11.0 の `src/struct/`（数の木・親ツリー）に乗り換えます。#41 を直します。normativepdf の ADR-0011 の決定 6 の 1 段目の、pdf-writer-mcp の側です。

## Why

親ツリーが `/Kids` の形の文書で、構造木に書き足すツールが、すでにある項目を消します（#41）。警告は出ません。

| 入力 | ツール | 入力の親ツリー | 出力の親ツリー | 測った版 |
| --- | --- | --- | --- | --- |
| `create_text_pdf`（`tagged: true`、5 ページ）の親ツリーを `/Kids` の形に組み替えたもの | `add_annotation` | 5 項目（鍵 0〜4） | 1 項目（鍵 5） | 0.30.1（#41 の本文） |
| S1000D Issue 4.2（46.8 MB、3,489 ページ） | `add_annotation` | 12,895 項目・節 429・深さ 2 | 1 項目・節 1 | 0.31.1（#41 のコメント、pikepdf 10.16.0） |

S1000D Issue 4.2 の出力では、`/StructParents` を持つ 3,489 ページのすべてと、`/StructParent` を持つ注釈 9,418 個のうち 9,417 個が、親ツリーに項目を持ちません（R-14.7.5.4-3 に反する）。`qpdf --check` は通ります。veraPDF（PDF/UA-1）は入力も出力も不適合で、違反した規則の数は出力のほうが少ないので、合否では分かりません。

原因は、数の木（§7.9.7）の読み方が、このリポジトリの中で 3 通りあることです。

| 場所 | 使うツール | 今の読み方 |
| --- | --- | --- |
| `src/services/struct-annot.ts`（`parentTreeNums`・`nextParentTreeKey`・`insertIntoNums`） | `add_annotation`・`tag_form_fields` | 根の `/Nums` だけを読む。`/Kids` の形では、項目 1 つの新しい木で `/ParentTree` を置き換える。`/ParentTreeNextKey` が無く `/Kids` の形のときは、鍵に 0 を使う |
| `src/services/struct-detach.ts`（`detachStructElements`） | `flatten_form` | 根の `/Nums` だけを読む。`/Kids` の形では何も外さない（消したウィジェットを指す `Form` 要素と、親ツリーの項目が残る） |
| `src/services/struct-dest.ts`（`numberTreeLookup`） | `add_bookmarks`（PDF/UA-2） | `/Kids` を辿る。`/Limits` は見ない。循環は深さ 32 で止める |

`struct-detach.ts` と、`/ParentTreeNextKey` が無いときの鍵 0 は、コードを読んで分かったことで、検体では測っていません。

normativepdf 0.11.0（2026-12-10 公開）は、数の木と親ツリーを読む・項目を足す・外す関数を持ちます（`readParentTree`・`lookupNumberTree`・`addToParentTree`・`removeFromParentTree`。normativepdf の `openspec/specs/struct/spec.md` の STRUCT-001〜014）。公開版の `addToParentTree` を S1000D Issue 4.2 に当てると、項目は 12,895 → 12,896、節は 429 のまま、書き換えは 3 オブジェクトで、pikepdf 10.16.0（qpdf 11.9.0）が同じ数を返します（2026-12-10 に確かめた）。

## What Changes

- `normativepdf` を 0.10.2 → 0.11.0 に上げる
- `struct-annot.ts`: 親ツリーに項目を足す処理を `addToParentTree` にする。`parentTreeNums`・`nextParentTreeKey`・`insertIntoNums` を消す
- `struct-detach.ts`: 鍵から要素を引く処理を `lookupNumberTree`、項目を外す処理を `removeFromParentTree` にする
- `struct-dest.ts`: `numberTreeLookup` を消し、`lookupNumberTree` を使う
- コアが投げる `ParentTreeError` を、`INVALID_PDF` の `PdfWriterError` にして返す

### 変わる振る舞い

| 入力 | 今 | 変更の後 |
| --- | --- | --- |
| 親ツリーが `/Kids` の形のタグ付きの文書に `add_annotation`・`tag_form_fields` | 親ツリーが、足した項目だけの木に置き換わる | すでにある項目が残り、足した数だけ増える。根は同じオブジェクトのまま |
| 同じ文書で `/ParentTreeNextKey` が無い | 鍵に 0 を使う（すでにある鍵と重なる） | 最大の鍵 + 1 を使う |
| 親ツリーが `/Kids` の形のタグ付きの文書に `flatten_form` | `Form` 要素と親ツリーの項目が残る | どちらも外す |
| `/ParentTreeNextKey` が親ツリーの最大の鍵以下の文書に `add_annotation`・`tag_form_fields` | その値を鍵に使う（すでにある鍵と重なる） | `INVALID_PDF` で断る |
| 親ツリーが §7.9.7 に合わない文書（読めない節、`/Limits` の食い違い、昇順でない鍵など）に、上の 3 ツール | 根の `/Nums` が読めれば書く | `INVALID_PDF` で断る |
| 親ツリーの `/Limits` が下の鍵と合わない PDF/UA-2 の文書に `add_bookmarks` | `/Limits` を見ずに全部の節を探すので、要素が見つかる | `/Limits` に従って引く。鍵が範囲の外なら、ページを指す行き先だけを書く（しおりは足せる） |

normativepdf で 2,914 件のコーパスを数えた結果では、親ツリーを持つ 590 件に、`/Kids` の形・§7.9.7 に合わない形・最大の鍵以下の `/ParentTreeNextKey` は、どれも 0 件です。下の 3 行で新しく断られる文書は、コーパスにはありません。

### 変わらない振る舞い

- 親ツリーが根の `/Nums` に項目を持ち、`/ParentTreeNextKey` が正しい文書（このサーバーが作るタグ付きの文書は、この形）での、足す項目・鍵・`/StructParent`・`/Tabs`・構造要素。出力のバイト列が同じかどうかは、実装のときに変更の前後で比べて record.md に書きます（オブジェクトを書く順が変わる可能性があります）
- タグの無い文書での `add_annotation`・`tag_form_fields`・`flatten_form`・`add_bookmarks`
- `/ParentTree` が無いタグ付きの文書に足すとき、親ツリーを間接オブジェクトとして新しく置くこと
- `preserveSignatures: true` の増分更新（書き換えたオブジェクトだけを足す）。親ツリーが `/Kids` の形のときは、書き換えるオブジェクトが、根ではなく葉とその祖先になります
- ツールの引数と、成功したときの応答の形

### 対象外

- `attach_file` の名前の木（`attachment-cos.ts` は根の `/Names` しか読まない）と、`doc-level.ts` の `nameTreeLeaves`。名前の木の鍵の順は、normativepdf（バイト列の順）と qpdf・PDFium・今の `attach_file`（Unicode に解いた後の順）で違うことが分かったので、normativepdf に鍵の比べ方を渡す引数を足した後（0.12.0）に、別の変更で行います（2026-12-10 の判断）
- 親ツリーに項目が無いページ・注釈を見つけること、直すこと（判定は pdf-verify-mcp#44、観測は pdf-reader-mcp#87）
- `ensure_tagged`・`tagged-cos.ts`（新しい構造木を作る側。根の `/Nums` に組む）
- `add_annotation`・`tag_form_fields`・`flatten_form`・`add_bookmarks` の、ほかの振る舞いの初版起こし

## Capabilities

- `struct-parent-tree`（新設。`kind: common`。ADDED: 001〜005）

4 つのツールにまたがる振る舞いなので、ツールごとの capability ではなく共通の capability にします（`page-copy` と同じ扱い）。起こす範囲は、親ツリーの読み書きだけです。`tests/struct-append.test.ts`・`tests/form-tagging.test.ts`・`tests/tagged-incremental.test.ts` にある、根が `/Nums` の文書での既存のテストには、仕様 ID を付けません。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| STRUCT-PARENT-TREE-001〜005 | `tests/struct-parent-tree.test.ts`。検体は、`create_text_pdf`（`tagged: true`、標準フォント、ASCII）で作った文書の親ツリーを、`tests/helpers/` の関数で `/Kids` の形（深さ 2）・`/Limits` の合わない形・`/ParentTreeNextKey` の小さい形に組み替えて作る（項目は変えない）。`TEST_FONT_PATH` が無くても回る |
| 実装の前に落ちること | 001・002・004 の Scenario が、変更の前の `src/` で落ちることを確かめてから実装する。003 は、今は断らないので落ちる。005 の 1 つ目は今も通るはず（`/Kids` を辿っているため）で、通ることを確かめる |
| 読み戻し | 出力の親ツリーは、このサーバーが使う normativepdf ではなく、テストの中で pdf-lib（`tests/helpers/pdf-lib-reader.ts`）で `/Kids` を降りて数える。手元では pikepdf（qpdf）の `NumberTree` と `qpdf --check` でも確かめる |
| S1000D Issue 4.2 | `add_annotation` を 1 回かけ、親ツリーの項目が 12,896、節が 429、足した注釈の `/StructParent` が 13326、`/ParentTreeNextKey` が 13327 であること（pikepdf）。ファイルは 46.8 MB でリポジトリに入れないので、手元で測って record.md に書く |
| 変わらないこと | 既存のテスト全件。根が `/Nums` の文書で、変更の前後の出力の親ツリー（項目・鍵・値）が同じ |
| CI の一覧 | typecheck・test（`TEST_FONT_PATH` あり・なし）・check・`openspec validate --all`・`spec-ids check` |

veraPDF の合否は受入に使いません（上の「Why」）。

## 仕様の確認

pdf-spec-mcp（`iso32000-2`）で、2026-12-09 に次を原文で読みました（normativepdf の change `number-name-parent-tree` のとき）。

| 節 | 要点 |
| --- | --- |
| §7.9.7 Table 37、§7.9.6 | 数の木の根は `/Kids` か `/Nums` のどちらか 1 つ。`/Limits` は中間の節と葉に必須で、下の最小と最大の鍵。鍵は昇順で、節どうしで重ならない |
| §14.7.5.4（R-14.7.5.4-1〜21）、Table 359 | 親ツリーは、内容項目であるオブジェクトごと、内容項目を含むコンテンツストリームごとに項目を持つ（R-14.7.5.4-3）。足す項目の鍵は `/ParentTreeNextKey` で、足したら増やす（-10・-11）。`/ParentTreeNextKey` はどの鍵よりも大きい（-9） |
| §14.7.2 Table 354 | `/ParentTreeNextKey` は Optional |
| §6.3.2.1 | 書き足した部分は規格に適合し、既存の部分と整合していなければならない |

この変更のために新しく読んだ節はありません。§14.7.5.3 Table 358（OBJR の `/Obj` は必須）と §12.3.2.3（structure destination）は、`struct-detach.ts`・`struct-dest.ts` の冒頭の記述によっていて、今回は読み直していません。実装の前に読み直します。

## 人が判断すること

### 1. 親ツリーが条文に合わない文書で、断るか、書き進めるか

案は、3 つのツールとも `INVALID_PDF` で断ることです（STRUCT-PARENT-TREE-003）。

- `add_annotation`・`tag_form_fields`: 別の案は、構造木に結び付けずに注釈だけ足して `warnings` で伝えることです。タグ付きの文書では、結び付けていない注釈は PDF/UA-1 の 7.18.1-1 に反する形になるので、案にしていません。
- `flatten_form`: 別の案は、焼き込みだけ行い、`Form` 要素と親ツリーの項目が残ったことを `warnings` で伝えることです。指す先の無い OBJR が残ります（今の `/Kids` の形での動きと同じ）。

### 2. エラーの `code`

案は `INVALID_PDF`（`retryable: false`）で、`detail.reason` を `PARENT_TREE`、`detail.anomalies` を形の種類の配列にします。入力のファイルが §7.9.7・§14.7.5.4 に合わないことが理由で、引数を変えても直らないためです。別の案は `UNSUPPORTED_PDF_FEATURE`（このサーバーが扱えない形、という意味）か、新しい `code` です。新しい `code` は family のエラーの契約（`common-errors`）に足すことになります。

### 3. `add_bookmarks` が `/Limits` に従うこと

`/Limits` の合わない親ツリーで、今は見つかる要素が見つからなくなり、しおりがページだけを指す場合が出ます（STRUCT-PARENT-TREE-005）。normativepdf の STRUCT-002・006（引くときは `/Limits` に従う）に合わせた結果です。別の案は、`add_bookmarks` だけ `readParentTree` で全項目を読んで探すことです（大きな文書では、しおり 1 本ごとではなく 1 回だけ読むようにする必要があります）。

### 4. `flatten_form` で外した葉のオブジェクト

項目が無くなって親の `/Kids` から外した葉は、どこからも参照されなくなります。案は、`flatten_form` がほかの消すオブジェクトと同じように消すことです（増分更新では free の項目になります）。

### 5. capability の名前と種類

`struct-parent-tree`（`kind: common`）。

### 6. 範囲

`attach_file` と `nameTreeLeaves` を入れないこと（上の「対象外」）。#41 の本文の「期待すること」は 2 点（数の木を `/Kids` と `/Limits` を含めて読み、足す・外すときも形を保つ／`/Kids` の形の検体のテスト）で、どちらもこの変更に入ります。実装 PR の本文に `Closes #41` を書く案です。

### 7. PR の切り方と版

PR は 1 本（`fix/struct-parent-tree`。提案 → 承認 → 実装 → archive）。版は 0.32.0（minor）を案とします。親ツリーが条文に合わない文書を新しく断るためです。
