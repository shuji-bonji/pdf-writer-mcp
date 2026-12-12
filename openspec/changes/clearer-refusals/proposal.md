---
approved: 2026-12-12
pr: 61
implementation: required
targets: [locations]
---

# Proposal

0.35.0 の場所の検査は、断るべきものを断っています。ただし、次の 2 つは断る理由が利用者に伝わりません。どちらも、断る範囲は変えずに、返す誤りの種類と文だけを直します。版は 0.35.1 を提案します。

1. 0.34.0 までの引数 `outputPath`・`split_pdf` の `outputDir` を渡すと、MCP の入力検査が `Unrecognized key: "outputPath"` だけを返し、代わりの `outputFile`・`outputFolder` を案内しない。
2. 入力の置き場所（または出力先）の中に、外を指すシンボリックリンクがあり、それを相対パスで渡すと、`DOC_NOT_FOUND`（`NOT_FOUND_IN_LOCATIONS`）になる。ファイルはそこにあるのに「見つからない」と返る。

人の依頼（2026-12-12、公開版の動作確認で見つけた軽微な点 1・2 を直す）に基づきます。2 は `src/services/locations.ts`（pdf-reader-mcp・pdf-verify-mcp と同じファイル）の変更で、3 つのリポジトリで同じ変更を出します。

## Why

| 今起きること | 利用者と LLM が受け取るもの | 直した後 |
| --- | --- | --- |
| `create_text_pdf` に `outputPath` を渡す | `Unrecognized key: "outputPath"`。何に直せばよいか分からない | `"outputPath" was removed in 0.35.0 … Pass "outputFile" instead: …` |
| 入力の置き場所の `innocent.pdf`（外を指すリンク）を `inputPath` に渡す | `DOC_NOT_FOUND`。名前の誤りだと受け取り、別のパスを探しにいく | `INVALID_ARGUMENT`（`OUTSIDE_LOCATIONS`）。リンクが外を指していると分かる |

## What Changes

- `tools/list` は変えない（`outputPath`・`outputDir` は出さないまま）。宣言に無いキーの誤り文のうち、`outputPath`（`outputFile` を持つツール）と `outputDir`（`outputFolder` を持つツール）だけ、代わりの引数と書き方を名指す。ほかのキーは今までどおり `Unrecognized key: "…"`
- 読むパスの相対パスが、場所の中のシンボリックリンクを通って外に出るとき、どこにも一致しなければ `DOC_NOT_FOUND` ではなく `INVALID_ARGUMENT`（`detail.reason: OUTSIDE_LOCATIONS`）で断る。リンクの先が存在するかは確かめず（外のファイルの有無を明かさない）、リンクの先のパスは本文に書かない。ほかの場所で一致するファイルがあれば、今までどおりそれを読む
- SPEC-WRITER-LOCATIONS-002・006 を変える（Scenario を足す）
- CHANGELOG

## Impact

- 断る範囲は変わらない。変わるのは、外を指すリンクの相対パスの `code`（`DOC_NOT_FOUND` → `INVALID_ARGUMENT`）と、0.34.0 までの引数の誤り文
- 影響するコード: `src/services/locations.ts`（3 リポジトリ共通）、`src/tools/public-args.ts`
