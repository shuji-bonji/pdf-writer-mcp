---
spec_id: WRITER
kind: tool
introduced_by: attach-file-name-tree
---
# attach-file Specification

## Purpose

`attach_file` が、添付の名前の木（ISO 32000-2 §7.9.6。`/Names` の `/EmbeddedFiles`）をどう読み、どこに 1 項目を足し、どの文書を断るかを定めます。木の読み書きは normativepdf の名前の木の関数（`readNameTree`・`insertIntoNameTree`）で行い、鍵の順は、名前をテキスト文字列として解いた Unicode の符号位置の順（`compareNameTreeKeysAsText`）です。

起こした範囲は名前の木の読み書きだけです。`attach_file` のほかの振る舞い（ファイル指定辞書・`/AF`・`/Params` の日時・MIME 型・`relationship` の警告・`preserveSignatures`）は、`tests/attachment.test.ts` にテストがありますが、まだ起こしていません。

## できないこと

- 葉を分けること（項目は、すでにある葉に足します）
- 条文に合わない名前の木を直すこと（断ります）

## Requirements

### Requirement: SPEC-WRITER-ATTACH-FILE-001 添付の名前の木を、すでにある形のまま読んで 1 項目足す

`attach_file` は、`/Names` の `/EmbeddedFiles` の名前の木（ISO 32000-2 §7.9.6 Table 36）を、根が `/Names` を持つ形でも `/Kids` を持つ形でも、根から葉まで読む（SHALL）。新しい添付は、すでにある節に 1 項目として足し、すでにある項目の順と節の形を変えない（SHALL）。根が `/Kids` を持つ木の根に `/Names` を足さない（SHALL。R-7.9.6-6）。結果の `attachments` には、木のすべての葉にある添付の名前を、木の順で入れる（SHALL）。名前の木が無い文書では、根が `/Names` だけを持つ木を新しく書く（SHALL）。

#### Scenario: 根が Kids の形の文書に添付すると、元の添付が残り、根は Kids だけを持つ

- **WHEN** `/EmbeddedFiles` の根が `/Kids` で、葉に `invoice.xml` の 1 項目がある PDF に、`zzz.xml` の名前で添付する
- **THEN** 出力の根は `/Kids` を持ち `/Names` を持たない。葉は 2 項目で、`/Limits` は `invoice.xml` と `zzz.xml` である。結果の `attachments` は `invoice.xml`・`zzz.xml` である

#### Scenario: 名前の木が無い文書に添付すると、根が Names だけの木ができる

- **WHEN** 添付の無い PDF に `a.txt` を添付する
- **THEN** 出力の `/EmbeddedFiles` は `/Names` に 1 項目を持ち、`/Kids` を持たない

### Requirement: SPEC-WRITER-ATTACH-FILE-002 添付の名前は、テキスト文字列として解いた順に並べる

`attach_file` は、新しい添付の鍵を、名前をテキスト文字列として解いた Unicode の符号位置の順（normativepdf の `compareNameTreeKeysAsText`）の位置に足す（SHALL）。すでにある鍵の順も、同じ比べ方で確かめる（SHALL）。

#### Scenario: 符号化の違う名前を、解いた後の順に並べる

- **WHEN** 添付の無い PDF に `invoice.xml`、続けて `2026請求書.pdf` を添付する
- **THEN** `/Names` の鍵は `2026請求書.pdf`、`invoice.xml` の順である

#### Scenario: 符号化の混ざった木に、さらに添付できる

- **WHEN** 上の 2 つの添付を持つ PDF に、`aaa.xml` を添付する
- **THEN** 失敗せず、`/Names` の鍵は `2026請求書.pdf`、`aaa.xml`、`invoice.xml` の順である

### Requirement: SPEC-WRITER-ATTACH-FILE-003 解いた結果が同じ名前の添付があれば断る

`attach_file` は、木のどの葉であっても、テキスト文字列として解いた結果が新しい名前と同じ鍵があれば、`INVALID_ARGUMENT` を返し、出力を書かない（SHALL）。鍵のバイト列が違っていても、解いた結果が同じなら同じ名前とする（SHALL）。

#### Scenario: Kids の形の木の葉にある名前と同じ名前を断る

- **WHEN** `/EmbeddedFiles` の根が `/Kids` で、葉に `invoice.xml` がある PDF に、`invoice.xml` の名前で添付する
- **THEN** `code` は `INVALID_ARGUMENT` で、出力のファイルは無い

#### Scenario: 符号化だけが違う同じ名前を断る

- **WHEN** 鍵が UTF-16BE の `A`（`FE FF 00 41`）である添付を持つ PDF に、`A` の名前で添付する
- **THEN** `code` は `INVALID_ARGUMENT` である

### Requirement: SPEC-WRITER-ATTACH-FILE-004 条文に合わない名前の木には足さない

`attach_file` は、`/EmbeddedFiles` の名前の木を読んで、§7.9.6 に合わない形（normativepdf の `TREE_ANOMALY_KINDS`）が 1 つでも記録されたら、`INVALID_PDF` を返し、出力を書かない（SHALL）。`detail.reason` は `NAME_TREE`、`detail.anomalies` は記録された種類の一覧とする（SHALL）。根が空の辞書であることは、この記録に数えない（SHALL）。

#### Scenario: 根が Kids と Names の両方を持つ木を断る

- **WHEN** `/EmbeddedFiles` の根が `/Kids` と `/Names` の両方を持つ PDF に添付する
- **THEN** `code` は `INVALID_PDF`、`detail.reason` は `NAME_TREE`、`detail.anomalies` に `kids-and-entries` があり、出力のファイルは無い

#### Scenario: 解いた順で昇順でない木を断る

- **WHEN** `/Names` の鍵が `zzz.xml`、`aaa.xml` の順である PDF に添付する
- **THEN** `code` は `INVALID_PDF`、`detail.anomalies` に `keys-not-ascending` がある

#### Scenario: 根が空の辞書の木には添付できる

- **WHEN** `/EmbeddedFiles` が空の辞書である PDF に `a.txt` を添付する
- **THEN** 失敗せず、`/EmbeddedFiles` は `/Names` に 1 項目を持つ
