---
approved: 2026-12-19
pr: 71
implementation: required
targets: [ensure-tagged]
---

# Proposal

## Why

PDF/A-4 を宣言した文書に `ensure_tagged` をかけると、出力の XMP から `pdfaid`（`pdfaid:part`・`pdfaid:rev`）が消えます（shuji-bonji/pdf-writer-mcp#47）。応答の `output.declares` は `{ pdfua: 2 }` と正しく読みますが、宣言を外したことは `replacedRequirements` にも `warnings` にも書きません。エージェントは PDF/A-4 と PDF/UA-2 の両方を名乗るファイルを作ったつもりで次に進みます。

2026-12-19 に 0.37.1 で再現しました（`create_text_pdf` → `ensure_pdfa`（`pdfa-4`）→ `ensure_tagged`。出力を pdf-verify-mcp の `identify_conformance` で読むと `pdfA: null`・`pdfUa.part: "2"`）。

逆の順（PDF/UA を宣言した文書に `ensure_pdfa`）では `pdfuaid` が残ります。`ensure_tagged` だけが宣言を落とします。

## What Changes

- ensure-tagged（ADDED 005）: 入力の XMP にある、このツールが書き換えない宣言（`pdfaid` の各項目）を、出力の XMP に残す。

## 人が判断すること

1. **残すか、外して応答に書くか**（#47 の「期待すること」の 1 と 2）。案は「残す」です。`ensure_pdfa` が `pdfuaid` を残すのと揃い、PDF/A-4 と PDF/UA-2 の両立は writer がすでに扱っている組み合わせです（SPEC-WRITER-ENSURE-PDFA-001 が断るのは PDF/UA-1 との組み合わせだけ）。
   - ただし、PDF/A-1〜3 を宣言した PDF 1.x の入力に `ensure_tagged` をかけ、PDF/UA-1 を名乗らせる組み合わせも同じく残ります。PDF/A-2a・-3a と PDF/UA-1 の両立は実運用で多い組み合わせなので、問題は無い見込みです。
2. **宣言でない XMP の項目**（`xmp:CreatorTool` など）。#47 の測定では `xmp:CreatorTool` も writer の名前に書き換わっていました。この変更は宣言だけを対象にし、ほかの項目は `xmp-carry`（SPEC-WRITER-OUTPUT-VERSION-003）の扱いに揃えるかを実装のときに確かめる案です。
3. 版: 出力が変わるので minor の案です。

## Impact

- PDF/A を宣言した文書の `ensure_tagged` の出力が、PDF/A の宣言を持ち続ける。PDF/A の要件をタグ付けで壊していないか（veraPDF での確認）は、今までどおり利用者の仕事（pdf-publish の手順）
