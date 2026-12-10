# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 には入りません。実装の変更はありません（`implementation: none`）。

## 1. 提案

- [x] 1.1 4 件の本文の長さを、OpenSpec と同じ範囲（見出しの次の行から最初の Scenario の手前まで）で測る
- [x] 1.2 4 つの ID を引用している箇所を `src/`・`docs/`・`CHANGELOG.md`・`tests/` で調べる
- [x] 1.3 proposal.md と差分の spec.md 3 つ（MODIFIED 4 件。Scenario は正本から写したまま）
- [x] 1.4 使い捨ての複製で `openspec archive` を回し、500 字超の警告が 0 件になることを確かめる
- [ ] 1.5 人の承認（「人が判断すること」4 点、`approved`・`pr`）

## 2. 取り込み

- [ ] 2.1 `openspec archive shorten-long-requirements --yes`
- [ ] 2.2 `npx openspec validate --all && npx spec-ids check` が通り、警告が 0 件である（`Totals` だけでなく警告の行も読む）。`spec-ids pr-scope` は archive の後に回す
- [ ] 2.3 record.md に書き足す
