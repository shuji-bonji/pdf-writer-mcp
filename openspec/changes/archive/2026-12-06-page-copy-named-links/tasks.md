# Tasks

## 1. 受入テスト

- [x] 1.1 `tests/page-copy.test.ts` に、名前で書いたリンク 4 種（`/Dest` のバイト列・GoTo の `/D`・GoToR・`/Dest` の名前オブジェクト）を 1 ページ目に置いた検体と、`extract_pages`・`merge_pdfs`・`split_pdf` のテストを足す
- [x] 1.2 変更前の `src/` で 3 件が落ちることを確かめる

## 2. 実装

- [x] 2.1 `src/services/named-links.ts`（`dropUnresolvedNamedLinks`）。`doc-level.ts` の `nameTreeLeaves` を export
- [x] 2.2 `page-ops-cos.ts`: 保存の前に呼び、`warnings` に数を書く。`split_pdf` はパートごと
- [x] 2.3 S1000D Issue 7 で、#38 の表の 12・41・1,826 を確かめる
- [x] 2.4 UC 差分オラクルの lock との差が、変更の前後で同じことを確かめる
- [x] 2.5 README（英語・日本語）・CHANGELOG

## 3. 承認と取り込み（人が判断する）

- [x] 3.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く
- [ ] 3.2 `openspec archive page-copy-named-links --yes`
