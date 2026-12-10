# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§7.5.8.4・§7.5.7 の全文、§7.5.8.1・§7.5.2 の要求の一覧）
- [x] 1.2 4 つの検体（`hybrid`・`mixed`・`stream`・`table`）で、全体を書き直すツール・ページを写すツール・増分更新を測る
- [x] 1.3 `readSourceForm` を変えた dist で、同じ検体と `npm test` を測る（変更はコミットしない）
- [x] 1.4 2 つの出力の形を、veraPDF（`pdfa-1b`）で測る
- [x] 1.5 proposal.md と差分の `specs/rewrite-xref-form/spec.md`（ADDED 001・002）
- [ ] 1.6 人の承認（「人が判断すること」6 点、`approved`・`pr`）

## 2. 受入テスト

- [ ] 2.1 変更の前のテストの件数を測って記録する（2026-12-11 の main は、フォントなしで 565 passed・56 skipped）
- [ ] 2.2 `tests/helpers/` に、ハイブリッド参照の検体と、相互参照ストリームにテーブルの節を追記した検体を組む関数を足す。組んだ検体を `qpdf --check` で確かめる
- [ ] 2.3 `tests/rewrite-xref-form.test.ts` に 001・002 の Scenario を足す。describe / it の名前に仕様 ID と Scenario 名を書く。期待値を仕様 ID のために変えない
- [ ] 2.4 実装の前に、002 の 3 件が落ち、001 の 2 件が通ることを確かめる

## 3. 実装

- [ ] 3.1 `src/services/edit-open.ts` の `readSourceForm` と `SourceForm` の注記
- [ ] 3.2 実装を逆にして、002 が落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 `hybrid`（Isartor test suite manual.pdf）で、全体を書き直す 9 つのツールを測り、出力を `qpdf --check` と pikepdf で確かめる
- [ ] 4.2 `stream`・`table` の出力が、0.33.0 とバイト列まで同じである（`SOURCE_DATE_EPOCH` を固定）
- [ ] 4.3 TEST_FONT_PATH 無しでも `npm test` が通る。TEST_FONT_PATH ありでも通る
- [ ] 4.4 CI の一覧（check:engines・check・typecheck・test・build・check:public-types）が終了コード 0
- [ ] 4.5 CHANGELOG（0.33.1 案）、`docs/DESIGN.md` の版の行
- [ ] 4.6 record.md
- [ ] 4.7 `openspec archive` の後、正本 `openspec/specs/rewrite-xref-form/spec.md` の先頭に front matter（`spec_id`・`kind`・`introduced_by`）と Purpose を書き足す（OpenSpec 1.14.1 は差分の front matter を写さない）
- [ ] 4.8 `npx openspec validate --all && npx spec-ids check` が通る（警告の行も読む）。`spec-ids pr-scope` は archive の後に回す
