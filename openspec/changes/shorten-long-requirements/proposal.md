---
approved: 2026-12-11
pr: 56
implementation: none
targets: [ensure-tagged, pdfua2, standard-font-encoding]
---

# Proposal

本文が 500 字を超える要求 4 件の文を詰めて、500 字以下にします。要求の数・仕様 ID・Scenario・テスト・サーバーの振る舞いは変えません。

## Why

`npx openspec validate --all` が、この 4 件に「Requirement text is very long (>500 characters)」の警告を出しています（検査は通ります）。`struct-parent-tree` と `attach-file-name-tree` の record.md に「前からある 500 字超の警告が 4 件」と書いてきた件です。警告が出たままだと、新しい警告が増えたときに気づきにくくなります。

本文の長さ（見出しの次の行から最初の Scenario の手前まで）は次のとおりです。

| 要求 | 今 | この変更の後 |
| --- | ---: | ---: |
| SPEC-WRITER-ENSURE-TAGGED-003 | 693 字 | 484 字 |
| SPEC-WRITER-PDFUA2-001 | 524 字 | 481 字 |
| SPEC-WRITER-PDFUA2-006 | 673 字 | 490 字 |
| SPEC-WRITER-STANDARD-FONT-ENCODING-004 | 607 字 | 475 字 |

## What Changes

4 件とも MODIFIED です。「（SHALL）」の付いた文の数と、引いている節番号・表番号は、変更の前後で同じです。Scenario は 1 字も変えません。normativepdf の同じ名前の変更と違い、この 4 件は言い換えだけでは 500 字に収まらないので、**外した文があります**。下の表の「外したもの」がそれです。

| 要求 | 外したもの | 言い換えたもの |
| --- | --- | --- |
| ENSURE-TAGGED-003 | (a) 最後の文「0.26.x までは、PDF 2.0 の入力を `INVALID_ARGUMENT` で断っていた。」（経緯。CHANGELOG の 0.27.0 にある）。(b) 版の判定の説明「ヘッダーが `%PDF-2.n`、または catalog の `/Version` が 2.0 以上」→「ヘッダーと `/Version`」。(c)「`flavour`（`pdfua-1` か `pdfua-2`）」の括弧（値は Scenario「PDF 2.0 で作った文書」の `pdfua-2` に残る）。(d)「今までどおり」 | 根拠の文「ISO 14289-1 §6.1 は PDF/UA-1 の版を 1.0〜1.7、ISO 14289-2 §6.1 は PDF/UA-2 の版を 2.0 とするため、PDF 2.0 の入力に PDF/UA-1 の宣言を書かない。」を、2 つの SHALL の括弧（「ISO 14289-2 §6.1」「ISO 14289-1 §6.1」）に移した。「SPEC-WRITER-PDFUA2-002 と同じ規則」→「PDFUA2-002」 |
| PDFUA2-001 | (a)「（変えるなら別の変更にする）」。(b) 根拠の括弧の「`part` は 2、」（本文の 1 文目にある）。(c)「今までどおり」 | 「生成系は PDF/UA-1 と同じく、適合を確かめていないことを warnings に書かない」→「PDF/UA-1 のときと同じく、適合を確かめていないことは warnings に書かない」。「（PDF/UA-1 の版は 1.0〜1.7）」→「（版は 1.0〜1.7）」 |
| PDFUA2-006 | (a)「前のページから続く要素は、手順が前のページに着くので選ばない。」（Scenario「前のページから続く要素は選ばない」に残る）。(b) 根拠の括弧の説明 3 つ（「文書内を指す行き先は structure destination にする」「`SD` は PDF 2.0 の項目で、`D` より優先される」「`Dest` と `A` を同時に置かない」）。節番号と表番号は残る。(c)「今までどおり」2 か所 | 「根拠は …」の文を、1 文目の SHALL の括弧に移した。「`/D` を残すのは、`SD` を知らないビューアがそのページへ飛べるようにするためである。」→「`/D` は、`SD` を知らないビューアのために残す。」 |
| STANDARD-FONT-ENCODING-004 | (a) 根拠の括弧の説明「WinAnsiEncoding の欄」「Table D.2 の字はすべて Times・Helvetica・Courier の系列でサポートする。shall」。(b) `code`・`retryable`・`next_actions[].action` の値の括弧（`FONT_REQUIRED`・`true`・`retry_with_fontPath`。3 つとも Scenario「日本語はいまどおり断る」に残る） | 「根拠は …」の文を、1 文目の SHALL の括弧に移した |

## 変わる振る舞い

ありません。

## 変わらない振る舞い

- `src/`・`tests/`・`tools/list` の応答・版（0.33.0）
- 仕様 ID とテスト名の対応。この 4 つの ID を引用している `src/` の注記・`docs/DESIGN.md`・`CHANGELOG.md` は、ID が変わらないのでそのままです

## 対象外

- 500 字以下の要求の文面
- 500 字に近い要求（400 字を超えるものがほかにあります）。警告が出ていないので触りません

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `ensure-tagged`: ENSURE-TAGGED-003 を MODIFIED
- `pdfua2`: PDFUA2-001・006 を MODIFIED
- `standard-font-encoding`: STANDARD-FONT-ENCODING-004 を MODIFIED

## Impact

- `openspec/specs/ensure-tagged/spec.md`・`openspec/specs/pdfua2/spec.md`・`openspec/specs/standard-font-encoding/spec.md`（archive で取り込み）

## 人が判断すること

1. **詰めるか、分けるか。** OpenSpec 1.14.1 は、MODIFIED の要求が今の正本にある Scenario を 1 つでも落とすと、`validate` と `archive` をエラーで止めます（normativepdf の同じ名前の変更で、2026-12-11 に確かめました）。分けるには、元の要求を REMOVED にして、残す部分にも新しい ID を採ることになります。この 4 つの ID は `src/` の注記 8 ファイル・`docs/DESIGN.md`・`CHANGELOG.md` から引用されているので、欠番にすると引用も直すことになります。案は「詰める」です
2. **外した文を、外してよいか。** 上の表の「外したもの」を 1 つずつ見てください。外すと正本から消える情報は次の 3 つです。残したいものがあれば、ほかを削って入れ直します
   - ENSURE-TAGGED-003 (b): 版の判定が「ヘッダーが `%PDF-2.n`」「`/Version` が 2.0 以上」のどちらかで成り立つこと（「または」）。詰めた文は「ヘッダーと `/Version`」で、どちらか一方でよいとは読み取りにくくなります
   - PDFUA2-006 (b)、STANDARD-FONT-ENCODING-004 (a): 節や表が何を言っているかの説明。番号は残るので、pdf-spec-mcp で引けば読めます
   - PDFUA2-001 (a):「変えるなら別の変更にする」
3. **警告をそのままにする、という選択。** CI は警告で止まりません。外す文を惜しむなら、この変更を出さない（または 524 字の PDFUA2-001 だけ直す）こともできます
4. **版。** 上げない案です
