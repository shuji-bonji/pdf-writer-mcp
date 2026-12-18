---
approved:
pr:
implementation: required
targets: [common-errors]
---

# Proposal

## Why

署名があり、空の利用者パスワードで開ける暗号化 PDF に編集ツールをかけ、返ってきた案内に 2 回従うと、`incremental: true` の成功応答が返り、できたファイルの署名は pdf-verify-mcp で `INVALID` になります（#45。Grok Build の評価 G-49 で、エージェントが実際にこの順で進めました）。

1. `ENCRYPTED_PDF` の `hint` が、`qpdf --decrypt` を例に復号を次の手として出す。復号はファイル全体を書き直すので、`/ByteRange` が指すバイトが残らない。
2. 暗号化を署名より先に確かめるので（SPEC-WRITER-COMMON-ERRORS-004）、署名があることが最初の応答に出ない。
3. `SIGNED_PDF` は `/ByteRange` という文字列の有無だけを見ていて、すでに書き直されたファイルにも `The edit can keep the signatures` と案内する。
4. `preserveSignatures: true` が、残すべき範囲がもう無いファイルでも成功する。
5. README・説明文・`next_actions` が、writer の測っていないこと（`keeps every signature valid`・`keeping the signatures intact`）を言っている。

## What Changes

writer が言えることを、(a) 自分の操作がバイトをどう扱うか、(b) `/ByteRange` が今のファイル上で SubFilter の条文どおりの配置か、の 2 つに限り、署名が有効かどうかは pdf-verify-mcp に任せます（設計の全文は #45 の本文）。

```mermaid
flowchart TD
  A["編集ツールの呼び出し"] --> B{"/Encrypt がある"}
  B -- はい --> C{"found が 1 以上"}
  C -- はい --> D["ENCRYPTED_PDF<br/>署名辞書があることを書く<br/>復号の例は出さない（005）"]
  C -- いいえ --> E["ENCRYPTED_PDF<br/>今の hint のまま"]
  B -- いいえ --> F{"found"}
  F -- "0" --> G["通常の編集"]
  F -- "1 以上" --> H{"doesNotFit の数"}
  H -- "found 未満" --> I["SIGNED_PDF<br/>preserveSignatures を案内して通す<br/>合わない・見ていない件数は warnings（013）"]
  H -- "found と同じ" --> K["SIGNED_PDF<br/>preserveSignatures を案内せず<br/>付けて呼ばれても断る（016）"]
```

- 005（MODIFIED）: 署名辞書を持つ暗号化文書では、`detail.byteRanges` を書き、`hint` に復号の例を出さない。
- 011（ADDED）: `/ByteRange` を整数の組の配列として読めたものだけを数える。
- 012（ADDED）: 配置を SubFilter ごとの条文で `fits`・`doesNotFit`・`notChecked` に分ける。
- 013（ADDED）: `SIGNED_PDF` に数を書き、合う配列があるときだけ `preserveSignatures` を案内する。
- 014（ADDED）: `allowBreakingSignatures` の成功は、署名辞書が出力に残ることを `warnings` に書く。
- 015（ADDED）: 応答・説明文・`instructions` は、署名が有効であることを言わない。
- 016（ADDED）: どの配列も合わない文書への `preserveSignatures` は断る。

### 変わる振る舞い

- 署名辞書を持つ暗号化文書の `ENCRYPTED_PDF`: `detail.byteRanges` が増え、`hint` の文が変わる（復号の例が無くなる）。
- `SIGNED_PDF`: `detail.byteRanges` が増える。どの配列も合わない文書では `next_actions` から `retry_with_preserveSignatures` が無くなり、`preserveSignatures: true` が断られる。
- `preserveSignatures: true` の成功: 合わない・見ていない配列があれば `warnings` が増える。
- `allowBreakingSignatures: true` の成功: `warnings` が 1 件増える。
- `retry_with_preserveSignatures` の `reason`、ツールの説明文 6 か所、引数の説明、README（英・日）、`instructions` の文。

### 変わらない振る舞い

- 暗号化を署名より先に確かめる順（004）。
- 署名辞書を持たない暗号化文書の `ENCRYPTED_PDF` の `hint`。
- すべての配列が合う文書（`selfmade-pades-lta.pdf`・`dss-pades-5sigs-doctimestamp.pdf`）での応答（`reason` の文のほか）。
- `retry_with_preserveSignatures`・`retry_with_allowBreakingSignatures` の `action` と `example`（pdf-publish が分岐に使う）。
- 増分更新の書き方そのもの。

### 対象外

- 鍵を導ける暗号化文書に、暗号化した増分更新を書くこと（#46）。
- 署名を付ける機能。
- pdf-publish-skill の側（pdf-publish-skill#6。この提案の承認の後に、Skill の本文を直す）。

## Capabilities

- `common-errors`（MODIFIED: 005、ADDED: 011〜016）

## 人が判断すること

#45 の「決めていないこと」の 4 点です。この提案は、それぞれ「おすすめ」の側で書いています。

| # | 決めること | おすすめ（この提案の書き方） | ほかの案 |
| --- | --- | --- | --- |
| 1 | `ETSI.CAdES.detached`・`ETSI.RFC3161` に `<` `>` の位置の判定を当てるか | **当てる**。Table 255 の「`Contents` の値を除く」と「`Contents` は十六進文字列」を合わせて読む。当てないと、#45 の再現でできた 2 ファイルは断る対象から外れる | `adbe.pkcs7.*` だけに当てる（条文が直接書いているのは §12.8.3.3.1 だけ） |
| 2 | `detail.byteRanges` の名前 | **`byteRanges: { found, fits, doesNotFit, notChecked }`**（family の `detail` の規約どおり camelCase） | — |
| 3 | `/SubFilter` を読む経路 | **すべてバイト列の走査で読む**。鍵を導けない暗号化文書でも同じ経路で読め、経路が 1 つで済む | 開いた文書のオブジェクトから読み、読めないときだけ走査する |
| 4 | `allowBreakingSignatures: true` の成功に、署名辞書が残ることを書くか | **書く**（014） | 書かない（今のまま） |

あわせて、版は minor（0.37.0）を案とします。`SIGNED_PDF` の `next_actions` が変わる文書があるためです。

## 確かめていないこと

- 検体のうち、「書き直したファイルに署名を 1 本足したもの」（013 の 1 つ目の Scenario）はまだ作っていません。
- #45 のコメントで作った検体（`enc-signed-modify-allowed.pdf`・`sig-x509-rsa-sha1.pdf` など）は pdf-agent-stack の docs の `specimens/` にあり、2026-12-09 の時点ではコミットされていません。このリポジトリの `tests/fixtures/` に入れられるかは、実装のときに確かめます。
- 判定の試作は Python で書いたもので（#45 の本文の 53 ファイル・75 配列の表）、writer のコードではありません。
