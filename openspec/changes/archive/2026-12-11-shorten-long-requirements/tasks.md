# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 には入りません。実装の変更はありません（`implementation: none`）。

## 1. 提案

- [x] 1.1 4 件の本文の長さを、OpenSpec と同じ範囲（見出しの次の行から最初の Scenario の手前まで）で測る
- [x] 1.2 4 つの ID を引用している箇所を `src/`・`docs/`・`CHANGELOG.md`・`tests/` で調べる
- [x] 1.3 proposal.md と差分の spec.md 3 つ（MODIFIED 4 件。Scenario は正本から写したまま）
- [x] 1.4 使い捨ての複製で `openspec archive` を回し、500 字超の警告が 0 件になることを確かめる
- [x] 1.5 人の承認（「人が判断すること」4 点、`approved`・`pr`）

## 2. 取り込み

- [x] 2.1 正本（`openspec/specs/`）に、差分の MODIFIED の文を取り込む。変更フォルダは `openspec/changes/` に残す（`spec-ids pr-scope` は、仕様 PR（`spec/*`）に `openspec/changes/archive/` への移動を通さない）
- [x] 2.2 `npx openspec validate --all && npx spec-ids check && npx spec-ids pr-scope` が通り、500 字超の警告が 0 件である（`Totals` だけでなく警告の行も読む）
- [x] 2.3 record.md に書き足す
- [x] 2.4 マージの後、実装 PR の種類のブランチ（`chore/` など）で `openspec/changes/shorten-long-requirements/` を `openspec/changes/archive/` へ移す
