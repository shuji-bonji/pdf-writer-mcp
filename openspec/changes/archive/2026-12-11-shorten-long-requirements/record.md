# record: shorten-long-requirements

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、取り込みの後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / pdf-writer-mcp 0.33.0（版は上げない）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-11 |
| きっかけ | `openspec validate --all` の 500 字超の警告 4 件（前からある）。引き継ぎの「残っている小さな項目」 |
| PR の切り方 | 1 本（`spec/shorten-long-requirements`、`implementation: none`）。提案 → 承認 → archive |
| 提案の前の測定 | 本文の長さ: ENSURE-TAGGED-003 693 字、PDFUA2-001 524 字、PDFUA2-006 673 字、STANDARD-FONT-ENCODING-004 607 字 → 484・481・490・475 字。「（SHALL）」の数は 6・3・4・5 で、前後で同じ。節番号・表番号の集合も前後で同じ |
| 採らなかった案 | 分ける案。normativepdf の同じ名前の変更で、Scenario を新しい要求へ移す MODIFIED を `openspec validate` がエラーにすることを確かめた |
| 使い捨ての複製での確認 | `openspec/` を `/tmp` に複製し、`approved`・`pr` を仮に埋めて `openspec archive` を回した。`validate --all` は 11 件とも通り、警告は 0 件 |
| 人が判断した箇所 | 2026-12-11。「人が判断すること」4 点は、提案の案のまま承認された（詰める・外した文は外してよい・警告を残さず直す・版は上げない。承認の commit `06c1089`） |
| 取り込み | `openspec archive` の後、`openspec validate --all` は 11 件とも通り、500 字超の警告は 0 件。`spec-ids check`・`spec-ids pr-scope` は終了コード 0。正本の 4 つの要求の Scenario は、取り込みの前後で 1 字も変わっていない（`git diff` で、変わった行が要求の本文の 4 行だけであることを確かめた） |
