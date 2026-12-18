# 記録: byte-range-fit

- 版: 実装の時点で pdf-writer-mcp 0.36.0（main `03bc5dc`）。OpenSpec 1.14.1。版は 0.37.0（2026-12-18 決定）
- きっかけ: #45（Grok Build の評価 G-49）。仕様 PR は #65（2026-12-18 承認・マージ）
- 人が判断した箇所（2026-12-18）: ETSI.CAdES.detached・ETSI.RFC3161 にも `<` と `>` の位置の判定を当てる（ETSI EN 319 142-1 V1.1.1 §6.3 k・§5.4.3 で確認。範囲から除くのが `<` `>` を含む 16 進文字列全体かは直接書いていない）、`/SubFilter` はすべてバイト列の走査で読む、`allowBreakingSignatures: true` の成功に署名辞書が残ることを書く、版は 0.37.0
- 検体（tasks.md の 1.2）: 仕様の Scenario が名指す `selfmade-pades-lta.pdf`・`dss-pades-5sigs-doctimestamp.pdf`・`sig-x509-rsa-sha1.pdf`・`6-1-12-t01-pass-a.pdf`・`enc-signed-modify-allowed.pdf` はこのリポジトリに無い。受入テストでは同じ形を手で組んだ:
  - 署名したまま = `/ByteRange` が `/Contents` の `<` と `>` の前後を指す文書（署名の値は 0 埋め。ダイジェストは計算しない仕様なので値は見ない）
  - 2 本の署名 = 上に増分更新で ETSI.RFC3161 の署名辞書を足したもの（`dss-pades-5sigs-doctimestamp.pdf` の代わり）
  - 全体を書き直した = 配列の値はそのままに、ヘッダーの後にコメントを足して位置をずらしたもの（`qpdf in.pdf out.pdf` の代わり）。そこに合う署名を 1 本足したもの
  - ファイルの外 = 小さな文書に `/ByteRange [0 1022 4862 6654]`
  - 暗号化 = normativepdf の `encryptPdf`（AESV3・空の利用者パスワード）で、署名辞書を 1 つ持つ文書
- 実装を外して（`containsSignature` だけの仮の数え方に戻して）受入テストが落ちることを確かめた: 14 件のうち 12 件が落ちる。残る 2 件（012 の x509 が notChecked、013 のすべて合う文書に warnings が無い）は仮の数え方でも同じ結果になる
- 未実施（tasks.md の 4.1）: #45 の再現の手順を実署名の公開検体で回すこと。手元に検体が無い
- 仕様と実装のずれ:
  - 014 は `set_metadata` の Scenario だけだが、ページを複製するツール（merge・split・extract・delete・reorder）も、出力に運ばれた署名辞書を出力のバイト列で数えて同じ警告を出す（複製したページの署名フィールドが `/V` で署名辞書を運ぶ。運ばれないこともあるので入力の数は使わない）
  - 辞書の境界を逆向きに探す区間ではリテラル文字列の中の `<<` を区別しない。`/SubFilter` を読み損ねたときは `notChecked` に入る（`fits` を `doesNotFit` に取り違えることはない）
  - オブジェクトストリームに入った署名辞書は走査で見えず、`found` に入らない（今までの `containsSignature` も同じ）
  - `fill_form`・`flatten_form` が出口の `warnings` を自分の `warnings` で置き換えていたので、つなぐようにした（014 の警告が消えないように）
