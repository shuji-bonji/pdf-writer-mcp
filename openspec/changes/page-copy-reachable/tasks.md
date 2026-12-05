# Tasks

## 1. 受入テスト

- [x] 1.1 `tests/page-copy.test.ts`（5 ページの検体をその場で組み立てる）
- [x] 1.2 変更前の `src/` で 6 件が落ちることを確かめる

## 2. 実装

- [x] 2.1 `cos-copy.ts`: 元のページツリーのオブジェクトの対応表（`pageObjects`）、運ぶページの番号を先に採る
- [x] 2.2 `doc-level.ts`: `/Names` の `/Dests`・`/Pages` を組み直す（`carryNames`）、`null` にした数の警告
- [x] 2.3 S1000D Issue 7 で、`extract_pages` と `split_pdf` の大きさ・時間・メモリーを測る（record.md）
- [x] 2.4 CI の一覧（check:engines・check・typecheck・test をフォントの有無の両方・build・check:public-types）
- [x] 2.5 CHANGELOG・版（0.29.0）・`docs/DESIGN.md` の版の行
- [ ] 2.6 UC 差分オラクル（`scripts/uc-oracle/run.mjs`）を手元で回す（クラウドにはフォントと入力が無く、回せなかった）

## 3. 承認と取り込み（人が判断する）

- [ ] 3.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く
- [ ] 3.2 `openspec archive page-copy-reachable --yes`
- [ ] 3.3 `openspec/specs/page-copy/spec.md` に front matter と Purpose を書く
