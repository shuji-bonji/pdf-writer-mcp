---
approved: 2026-12-12
pr: 60
implementation: required
targets: [locations, allowed-dirs, common-errors]
---

# Proposal

0.34.0 の `allowedDirs`（読む場所と書く場所を区別しない 1 組の許可フォルダー）をやめ、利用者が起動時に目的ごとに決めた 2 つの場所に置き換えます。

- **入力の置き場所**: 環境変数 `PDF_INPUT_DIRS` か設定ファイル `~/.config/pdf-agent-stack/config.json` の `inputDirs`。読むだけで、複数指定できます
- **出力先**: `PDF_OUTPUT_DIR` か `outputDir`。サーバーが書く唯一のフォルダーで、読むこともできます

公開する引数も、書く場所を選べない形にします。`outputPath`（任意の絶対パス）を `outputFile`（出力先からの相対パス）に、`split_pdf` の `outputDir` を `outputFolder` に置き換え、既存のファイルは `overwrite: true` のときだけ置き換えます。読むパスは、2 つの場所を基準にした相対パスも受けます。環境変数と設定ファイルのキーは pdf-reader-mcp 0.35.0・pdf-verify-mcp 0.36.0 と共通です。版は 0.35.0 を提案します。

方針は 2026-12-12 に人が決めました（s1000d-stack core 0.32.0 にそろえる。判断の資料はプロジェクトの `locations-comparison.md` で、4 章の 1〜4 をすべて案のとおり）。0.34.0 は、この版を公開した後に人が `npm deprecate` で 0.35.0 へ案内します。

## Why

0.34.0 は、パスの引数（`inputPath`・`inputPaths`・`outputPath`・`outputDir`・`attachmentPath`・`fontPath`）を 1 組の許可フォルダーで確かめていました。外部報告（CWE-73）への対応としては足りていますが、次の 3 点が残りました。

| 残ったこと | 起きること |
| --- | --- |
| 読む場所と書く場所を区別しない | 入力やフォントだけを置いたつもりのフォルダーにも `outputPath` で書ける |
| 既存のファイルを黙って置き換える | 許可フォルダーの中の入力の PDF や別の成果物を、確認なしに上書きできる |
| `split_pdf` の `prefix` を確かめない | `outputDir` は確かめるが、`prefix: "../x"` で外に書ける |

s1000d-stack（core 0.32.0）は同じ問題を、目的ごとの場所と、出力先からの相対パスで解きました。PDF family も同じ考え方にそろえ、3 つのサーバーで設定を共有します。

## What Changes

- **BREAKING** `PDF_WRITER_ALLOWED_DIRS`・`allowedDirs` を読まない（読み替えない）。書かれていれば起動時に警告する（capability `allowed-dirs` を削除）
- **BREAKING** `tools/list` から `outputPath` と `split_pdf` の `outputDir` を外し、`outputFile`・`outputFolder`・`overwrite` を足す
- 読むパスは、絶対パスなら入力の置き場所か出力先の中だけ。相対パスはその 2 つを基準に探し、2 か所以上で見つかれば候補を示して断る
- 書くのは出力先の中だけ。`.pdf` で終わる名前、サブフォルダーは作る、既存のファイルは `overwrite: true` のときだけ置き換える。`split_pdf` は部品のどれかが既にあれば何も書かない。`prefix` にフォルダーの区切りを使えない
- 公開の引数を内部の引数（絶対パスの `outputPath`・`outputDir`）に直す層を `src/tools/public-args.ts` に置く。サービスとハンドラは変えない
- 場所の規則は `src/services/locations.ts` に置き、pdf-reader-mcp・pdf-verify-mcp と同じファイルを使う
- common-errors 006 の Scenario を `outputFile` の言い方に直す（振る舞いは同じ）
- README（英語・日本語）・`SECURITY.md`・`docs/DESIGN.md`・CHANGELOG

## 移行

```json
{
  "inputDirs": ["/Users/you/Documents/pdf-in", "/Users/you/Library/Fonts"],
  "outputDir": "/Users/you/Documents/pdf-out"
}
```

`outputPath: "/Users/you/Documents/pdf-out/report.pdf"` は `outputFile: "report.pdf"` に、`split_pdf` の `outputDir` は `outputFolder` に書き換えます。

## 対象外

- 確かめてから読み書きするまでの間に、シンボリックリンクの先を差し替えること（同じマシンで別のプロセスを動かせる相手）
- 出力先にあるファイルの一覧を返すツール（別の提案）
