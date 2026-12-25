---
approved: 2026-12-25
pr: 99
implementation: required
targets: [pdfua2]
---

# Proposal

## Why

2026-12-25 の公開版（0.43.0）の試用で見つけました。PDF/UA-2 を宣言した文書に `attach_file` で添付するとき、`description` を渡さないと、出力は veraPDF 1.28.2 の PDF/UA-2 の規則 `8.14.1-1` で落ちます。`description` を渡すと通ります。writer の応答に、このことを知らせる項目はありません。

| `attach_file` の呼び方（PDF/UA-2 の文書、1,723 規則を通るもの） | veraPDF `pdfua-2` |
| --- | --- |
| `description` なし | `8.14.1-1` で不適合 |
| `description: "..."` | 適合 |

PDF/UA-1 の文書では、`description` が無くてもこの規則は出ません。

利用者（LLM・Skill）は、採点（pdf-verify-mcp の `validate_conformance`）まで進まないと気づけません。writer は、PDF/UA-2 の文書への編集で宣言と合わなくなることを、ほかのツールでは防ぐか知らせています（SPEC-WRITER-PDFUA2-006〜008）。

## What Changes

- pdfua2（ADDED 009）: PDF/UA-2 を宣言した文書（XMP の `pdfuaid:part` が 2）に `attach_file` を呼び、`description` が無いか空のときは、添付は今までどおり書き、`warnings` に、ファイル指定辞書に `/Desc` が無いことと、`description` を渡して呼び直す手を書く。

変えないもの: 添付の書き方（ファイル指定辞書・名前の木・`/AF`）、PDF/UA-1 の文書とタグの無い文書への `attach_file` の応答、`relationship` が無いときの警告。

版の案: 0.44.0（minor。応答の `warnings` が増える）。

## 人が判断すること

本人はまだ次の点を選んでいません。おすすめの案で書きました。

1. **知らせ方。** おすすめ: 警告（`warnings`）。添付は書く。
   - 別案 A: 断る（`INVALID_ARGUMENT`）。PDF/UA-2 の宣言と合わない出力を作らないが、採点を求めていない利用者の添付も止める。0.43.0 まで通っていた呼び出しが通らなくなる。
   - 別案 B: ファイル名を `/Desc` に入れる。採点は通るが、利用者が書いていない説明を writer が作ることになる。
2. **条文の確認。** この提案の根拠は veraPDF の実測だけです。ISO 14289-2 の該当の条文（veraPDF の規則の番号からは §8.14.1）は、クラウドに仕様書が無く、読んでいません。警告の文に条項番号を書くかどうかは、Mac の pdf-spec-mcp（`pdfua2`）で原文を確かめてから決めます。原文を確かめるまでは、警告の文は veraPDF の規則の番号だけを書きます。確かめた結果は、承認の前にこの提案に書き足します。

1 本の PR で、仕様 → 承認 → 実装 → archive の順に進めます（AGENTS.md）。
