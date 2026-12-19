---
approved: 2026-12-19
pr: 72
implementation: required
targets: [ensure-pdfa]
---

# Proposal

## Why

shuji-bonji/pdf-writer-mcp#48 の 2 つの不具合を扱います。どちらも 2026-12-19 に 0.37.1 で再現しました（`create_text_pdf` の出力に `ensure_pdfa` をかけ、応答を読む）。

1. **添付の無い入力に `pdfa-4f` を宣言しても、`declarationRisks` に何も出ない。** `output.declares` は `pdfa: "4f"` になり、`declarationRisks` にはフォントの `FONT_NOT_EMBEDDED` しか入りません。veraPDF 1.30.0 は、この出力を `ISO 19005-4:2020 6.9-5`（`EmbeddedFiles` キーが要る）で落とします（#48 の測定。同じ入力に `pdfa-4` をかけた出力は 109/109 で通る）。`declarationRisks` は「宣言がすでに偽だと分かっているとき」に出す項目ですが、writer は入力に埋め込みファイルが無いことを読めるのに報告していません。
2. **2 回目の `ensure_pdfa` が、何も足していないのに `addedRequirements` に 2 件を挙げる。** すでに `pdfaid:part` 4 を宣言した文書に `pdfa-4` をかけると、`XMP pdfaid (part 4, rev 2020)` と `removed the Info dictionary` が並びます。出力インテントは、すでにあるとき `addedRequirements` に入れず warning に回していて、こちらは決めたとおりです。

## What Changes

- ensure-pdfa（ADDED 005）: `flavour` が `pdfa-4f` で、入力のカタログの `/Names` に `/EmbeddedFiles` が無いとき、宣言は書き、`declarationRisks` に `code: "NO_EMBEDDED_FILE"`・`measuredRuleId: "ISO 19005-4:2020 6.9-5"` を入れる。`next_actions` の代わりに `detail` で `pdfa-4` か、先に `attach_file` を案内する。
- ensure-pdfa（ADDED 006）: `addedRequirements` には、入力に無く、このツールが足したものだけを挙げる。入力の `pdfaid` が書こうとする値と同じなら挙げず、入力に Info 辞書が無ければ「Info 辞書を外した」を挙げない。

## 人が判断すること

1. **添付の無い入力に `pdfa-4f` を指定されたときの扱い**（#48 の「期待すること」の 1）。案は B（宣言は書き、`declarationRisks` に出す）です。
   - 案 A: `INVALID_ARGUMENT` で断る。宣言が偽になるのを防げますが、「添付は後で `attach_file` で足す」という順で作る使い方を断ることになります（`attach_file` は `ensure_pdfa` の後でも呼べます）。
   - 案 B: `FONT_NOT_EMBEDDED` と同じ扱い（B-21: 宣言は書き、判定は veraPDF に任せる）に揃います。破壊的変更になりません。
2. **`code` の名前**: `NO_EMBEDDED_FILE` の案です（#48 の例のとおり）。
3. **根拠**: ISO 19005-4 の条文は pdf-spec-mcp のコーパスに無い（pdf-agent-stack#56 は normativepdf#1 と重複として閉じた）ので、veraPDF の規則 `ISO 19005-4:2020 6.9-5` の実測を根拠にします。SPEC-WRITER-ENSURE-PDFA-003・004 と同じ扱いです。
4. **版**: 応答の項目が増えるだけなので minor の案です。

## Impact

- `pdfa-4f` を添付なしで宣言した呼び出しで、`declarationRisks` が出るようになる。受け側が `declarationRisks` の有無で分岐していれば、これまで成功として扱っていた応答が「危険あり」になる
- 2 回目以降の `ensure_pdfa` の `addedRequirements` が短くなる（空になることがある）
- uc-oracle に検体（添付なし + `pdfa-4f`）を足して veraPDF の結果を固定するのは、pdf-agent-stack 側の作業として別に扱う（#48 の「期待すること」の 3）
