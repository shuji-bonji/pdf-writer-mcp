# 記録: ensure-tagged-keeps-pdfaid

- 版: 実装の時点で pdf-writer-mcp 0.37.1（main `1bbeb32`）。OpenSpec 1.14.1。版は proposal の案どおり minor（リリース時に決める）
- きっかけ: #47。仕様 PR は #71（2026-12-19 承認・マージ）
- 人が判断した箇所（2026-12-19、#71 の承認）: 入力の PDF/A の宣言は「残す」。宣言でない XMP の項目は、この変更の対象にしない。版は minor の案
- 受入テスト: `tests/ensure-tagged-keeps-pdfaid.test.ts`（4 件）
  - PDF/A-4（`ensure_pdfa` の出力）→ `pdfaid:part` 4・`pdfaid:rev` 2020 が残り、`declares` は `{ pdfa: "4", pdfua: 2 }`
  - PDF/A-2b（`ensure_pdfa` は 2b を作れないので、3b の出力の XMP の `<pdfaid:part>3` を同じ長さの `2` に置き換えて作った）→ `{ pdfa: "2b", pdfua: 1 }`
  - 属性の形（`pdfaid:part="2"`・`pdfaid:amd="2005"`）を pdf-lib で書いた入力 → 要素の形で残る
  - PDF/A を宣言しない入力 → `pdfaid` を足さない
- 実装を外して（`src/` を main に戻して）受入テストが落ちることを確かめた: 4 件のうち 3 件が落ちる（宣言しない入力の 1 件は元から通る）
- 再現（tasks.md の 2・#47 の手順）: `create_text_pdf`（`pdfVersion: "2.0"`）→ `ensure_pdfa`（`pdfa-4`）→ `ensure_tagged` を、npm の 0.37.1 とこのブランチの dist で回し、出力を pdf-verify-mcp 0.38.0 の `identify_conformance` で読んだ
  - 0.37.1: `declares` `{ pdfua: 2 }`、`identify_conformance` は `pdfA: null`
  - このブランチ: `declares` `{ pdfua: 2, pdfa: "4" }`、`identify_conformance` は `pdfA.part: "4"`。XMP に `<pdfaid:rev>2020</pdfaid:rev>` がある
- 実装: tasks.md の 3.1 は `edit-ensure-tagged.ts` と `xmp-carry.ts` を名指ししているが、XMP を書くのは `tagged-cos.ts` の `writeXmpRequirements` だったので、そこで入力の `pdfaid` を読んで `writeXmpMetadata` に渡した。`xmp-cos.ts` の宣言の読み取りは要素の形だけで `amd` を読まないため、属性の形と `amd` も読む小さな読み取りを置いた。`xmp-build.ts` に `pdfaAmd` を足した
- 未実施（tasks.md の 4.2）: veraPDF で PDF/A-4 と PDF/UA-2 を測ること。クラウドの環境に veraPDF が無い
- 仕様と実装のずれ・残したこと:
  - proposal の「人が判断すること」2 のとおり、`xmp:CreatorTool` などの宣言でない項目は今までどおり作り直す（再現の出力でも `xmp:CreatorTool` は writer の名前になっている）。`set_metadata`・`ensure_pdfa` が使う `syncXmpWithInfo`（SPEC-WRITER-OUTPUT-VERSION-003）に揃えるかは、別の変更として扱う
