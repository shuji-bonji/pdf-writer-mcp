# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 今のコードを読む（`struct-annot.ts`・`struct-detach.ts`・`struct-dest.ts` と、その呼び出し元）
- [x] 1.2 normativepdf 0.11.0 の公開版で、S1000D Issue 4.2 に `addToParentTree` を当てて確かめる
- [x] 1.3 proposal.md と差分の `specs/struct-parent-tree/spec.md`（001〜005）
- [ ] 1.4 人の承認（「人が判断すること」7 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 §14.7.5.3 Table 358 と §12.3.2.3 を pdf-spec-mcp で読み直す
- [x] 2.2 `tests/helpers/parent-tree.ts` に、タグ付きの文書の親ツリーを `/Kids` の形・`/Limits` の合わない形・`/ParentTreeNextKey` の小さい形に組み替える関数と、出力の親ツリーを pdf-lib で `/Kids` を降りて数える関数
- [x] 2.3 `tests/struct-parent-tree.test.ts`: 001〜005。describe / it の名前に仕様 ID と Scenario 名を書く。期待値を仕様 ID のために変えない
- [x] 2.4 実装の前に、001・002・003・004 の Scenario が落ち、005 の 1 つ目が通ることを確かめる（13 件のうち 9 件が落ちた。record.md）

## 3. 実装

- [x] 3.1 `normativepdf` を 0.11.0 に上げる（`package.json`・`package-lock.json`）
- [x] 3.2 `struct-annot.ts` を `addToParentTree` に乗り換える。`ParentTreeError` を `INVALID_PDF` にする（共通の処理は `src/services/parent-tree.ts`）
- [x] 3.3 `struct-detach.ts` を `lookupNumberTree`・`removeFromParentTree` に乗り換える
- [x] 3.4 `struct-dest.ts` を `lookupNumberTree` に乗り換える
- [x] 3.5 実装を 1 か所ずつ逆にして、対応するテストが落ちることを確かめる（13 通り。1 通りは同じ結果になる書き換えだった）

## 4. 確かめる

- [x] 4.1 `npm test` を `TEST_FONT_PATH` あり・なしの両方で回す
- [x] 4.2 根が `/Nums` の文書で、変更の前後の出力を比べる（4 つの出力がバイト列まで同じ）
- [x] 4.3 S1000D Issue 4.2 に `add_annotation` をかけ、pikepdf で項目 12,896・節 429・`/StructParent` 13326・`/ParentTreeNextKey` 13327 を確かめ、`qpdf --check` を通す
- [x] 4.4 `/Kids` の形のタグ付きフォームに `tag_form_fields` → `flatten_form` をかけ、pikepdf で項目の数を確かめる
- [x] 4.5 CHANGELOG（0.32.0 案。英語。症状・原因・なぜ検知できなかったか）、`docs/DESIGN.md` の版の行（README 英日は変えていない。ツールの引数と説明文が変わらないため）
- [x] 4.6 record.md
- [ ] 4.7 `openspec archive` の後、`openspec/specs/struct-parent-tree/spec.md` の先頭に front matter（`spec_id: WRITER`・`kind: common`・`introduced_by: struct-parent-tree`）と Purpose を書き足す（**proposal.md の `pr:` が空なので、archive の前で止めている**）
- [ ] 4.8 `npx openspec validate --all && npx spec-ids check` が通る（警告の件数も読む）。`spec-ids pr-scope` は archive の後に回す（archive の前の時点では、validate は 10 件とも通り、この変更に警告は無い。`spec-ids check` は終了コード 0）
