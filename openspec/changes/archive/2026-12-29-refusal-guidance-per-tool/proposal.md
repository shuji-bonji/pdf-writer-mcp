---
approved: 2026-12-29
pr: 108
implementation: required
targets: [common-errors]
---

# Proposal

## Why

2026-12-27〜29 の試用（公開版 0.43.2）で、断りの応答が案内する手のうち、そのツールでは実行できないものと、writer の方針に合わないものが見つかりました（#102、#103 の 5）。

1. **`preserveSignatures` を引数に持たないツールが、`preserveSignatures: true` での呼び直しを案内する（#102）。** 署名つきの PDF を `merge_pdfs`・`split_pdf`・`extract_pages`・`delete_pages`・`reorder_pages`・`rotate_pages`・`fill_form`・`flatten_form` に渡すと、`SIGNED_PDF` の `next_actions[0]` が `retry_with_preserveSignatures`（`example: { "preserveSignatures": true }`）になります。この 8 ツールの `tools/list` の `inputSchema` に `preserveSignatures` はありません。案内どおりに呼び直すと、`Input validation error: … Unrecognized key` で断られます。SPEC-WRITER-COMMON-ERRORS-013 が、ツールを分けずに「`retry_with_preserveSignatures`、`retry_with_allowBreakingSignatures` の順」と決めているためです。暗号化文書の側（022）は、呼び直せば通るときだけこの手を書きます。
2. **`/P` が変更を許さない暗号化文書に、復号のコマンドを案内する（#103 の 5）。** 利用者パスワードが空で `/P -1324`（ビット 4 が 0）の文書に `rotate_pages` などを呼ぶと、`ENCRYPTED_PDF` の `hint` が `qpdf --decrypt in.pdf out.pdf` で復号した複製を編集できると書きます。`ENCRYPTION_PERMISSION_DENIED` の側（025）は、許可を回避する手になるので復号の例を書きません。同じ文書でも、呼んだツールによって案内が分かれています。

## What Changes

- common-errors（MODIFIED 013）: `retry_with_preserveSignatures` を書く条件に「呼ばれたツールが `preserveSignatures` を引数に持つ」を足す。`preserveSignatures` を引数に持つ 9 ツールの応答は変わらない。
- common-errors（ADDED 026）: `preserveSignatures` を引数に持たないツールの `SIGNED_PDF` は、`next_actions` を `retry_with_allowBreakingSignatures` だけにし、`hint` に、増分更新で書けるツールの名前を書く。
- common-errors（ADDED 027）: 暗号化辞書の `P` のビット 4 が 0 の文書の `ENCRYPTED_PDF` は、`hint` に復号のコマンドの例を書かない。

変えないもの: `code`・`retryable`・`detail`、`action` と `example` の値、`preserveSignatures` を引数に持つ 9 ツールの応答、`P` のビット 4 が 1 の文書と鍵を導けない文書への案内、成功の応答。

版の案: patch（断りの応答の `next_actions` と `hint` だけが変わる）。

## 人が判断すること

本人はまだ次の点を選んでいません。おすすめの案で書きました。

1. **#102 の直し方。** おすすめ: 引数に持たないツールでは `retry_with_preserveSignatures` を出さず、対応ツールの名前を `hint` に書く。
   - 別案: 8 ツールにも `preserveSignatures` を足す。ページの複製・回転・フォームの値を増分更新で書く実装が要り、DocMDP と `/P` の扱いも決める必要があるので、この変更には入れません。
2. **#103 の 5 を入れるか。** おすすめ: 入れる（027）。
   - 別案 A: 今のままにする。`P` が許さない編集のために復号を案内する文が残ります。
   - 別案 B: どの暗号化文書にも復号を案内しない。`P` がすべてを許す文書（`/P -4` など）で、全体を書き直すツールを使う道の案内が無くなります。
3. **027 の条件をビット 4 だけで決めること。** Table 22 は、ページの挿入・回転・削除をビット 11 でも許します。ビット 4 が 0 でビット 11 が 1 の文書に `rotate_pages` を呼んだときは、条文の上では許された操作ですが、027 では復号を案内しません（案内を出さない側に倒しています）。ビット 11 も見るなら、ツールごとの対応表を決める必要があります。

条文について: Table 22 のビットの意味は、2026-12-25 に Mac の pdf-spec-mcp で確かめた結果（変更 `encrypted-incremental-update` の記録）に基づきます。今回、原文を読み直してはいません。

1 本の PR で、仕様 → 承認 → 実装 → archive の順に進めます（AGENTS.md）。同じ PR に、仕様に関わらない文の修正（#103 の 1〜4）を入れています。
