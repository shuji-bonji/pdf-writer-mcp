---
approved: 2026-12-12
pr: 59
implementation: required
targets: [allowed-dirs]
---

# Proposal

環境変数 `PDF_WRITER_ALLOWED_DIRS` か設定ファイル `~/.config/pdf-agent-stack/config.json` の `allowedDirs` で、20 ツールが読み書きできるディレクトリを限定します。**設定は必須**とし（2026-12-12 に人が判断。下の「判断の結果」）、パスの引数（`inputPath`・`inputPaths`・`outputPath`・`outputDir`・`attachmentPath`・`fontPath`）は、シンボリックリンクを解いた実際のパスが許可したディレクトリの中に無ければ、読まず・書かずに断ります。設定が無ければ、パスを伴う呼び出しをすべて断ります。

## Why

2026-12-11 に、外部の報告者からメールで、`attach_file` の `attachmentPath` に対する「制限のないファイルの読み取り」（CWE-73）の報告が届きました。報告の再現キットは、pdf-writer-mcp 0.33.1 を `supergateway` で HTTP に公開し、`attach_file` の `attachmentPath` に `/etc/passwd` を渡して `returnBase64: true` で受け取ると、返った PDF の埋め込みファイルにコンテナの `/etc/passwd` が入っていることを示すものです。

### ソースで確かめたこと（0.33.1 の main）

`src/utils/validation.ts` の `zPath` が確かめるのは、絶対パスであることと、`..` の区切りを含まないことだけです。読み書きできる場所は限定していません。

| 引数 | 使うツール | 読む・書く | 中身の扱い |
| --- | --- | --- | --- |
| `attachmentPath` | `attach_file` | 読む | ファイルの種類を問わず、バイト列をそのまま PDF に埋め込む（`attachment-cos.ts` の `readFile`） |
| `inputPath`・`inputPaths` | 編集の 17 ツール | 読む | PDF として読めなければ `INVALID_PDF` |
| `fontPath` | 作成の 3 ツールと、文字を描く編集ツール | 読む | フォントとして読めなければ失敗する |
| `outputPath`・`outputDir` | 20 ツール | 書く | 親のディレクトリを作り（`mkdir -p`）、同じ名前のファイルがあれば上書きする（`output-write.ts`） |

報告の再現キットは実行していません。

2026-12-12 に、0.33.1 の dist のハンドラを直接呼んで測りました（macOS、Node v24.16.0、`PDF_WRITER_FONT` なし）。

| 測ったこと | 結果 |
| --- | --- |
| 一時ディレクトリ `A` の PDF に、別の一時ディレクトリ `O` の `secret.txt`（目印の文字列入り）を `attach_file` で添付し、`A` に書く | 成功する。出力の PDF のバイト列に目印の文字列がある |
| `O` の既存のファイル（中身 `ORIGINAL`）を `create_text_pdf` の `outputPath` に渡す | 成功する。ファイルの先頭は `%PDF-1.7` になり、元の中身は残らない |

変更の前のテストの件数（tasks の 2.1。`PDF_WRITER_FONT` を外して実行）: `TEST_FONT_PATH` なしで 573 passed・55 skipped、ありで 626 passed・2 skipped。`PDF_WRITER_FONT` を設定したままだと、フォントが無いことを前提にした 15 件が落ちます（この変更とは関係ありません）。

### この動作で起きること

ツールを呼ぶのは LLM です。LLM が読んだ文書の中に指示があり、LLM がそれに従うと、次のことが起きます。

| 呼び出し | 起きること |
| --- | --- |
| `attach_file` の `attachmentPath` に `~/.ssh/id_ed25519`・`~/.aws/credentials`・`.env` の絶対パス | サーバーのプロセスが読めるファイルが、添付として PDF に入る。`returnBase64: true` なら LLM に渡り、`outputPath` なら指定した場所に置かれる |
| `outputPath` に `~/.zshrc`・`~/.ssh/authorized_keys` などの絶対パス | そのファイルが PDF のバイト列で上書きされる。中身は PDF なので設定としては働かないが、元の内容は失われる |
| `outputPath` に、ほかのプログラムが読む場所 | PDF が置かれる |

報告が指摘したのは `attachmentPath` だけですが、書く側（`outputPath`・`outputDir`）は、元のファイルを失わせるので、読む側より影響が大きい場合があります。この提案は、パスの引数をすべて対象にします。

サーバーは stdio で動くので、報告の CVSS の前提（認証なしでネットワークから呼べる）は、利用者が HTTP に公開した場合だけ成り立ちます。上の表は、stdio のままでも起きる経路です。クライアントがツールの呼び出しのたびに利用者へ確認を求める設定なら、利用者が止められます。

## What Changes

- 環境変数 `PDF_WRITER_ALLOWED_DIRS`（OS のパスの区切り文字で区切った、絶対パスの一覧。POSIX は `:`、Windows は `;`）を読む
- 設定したとき、パスの引数は、実際のパスが一覧のどれかのディレクトリの中に無ければ、`INVALID_ARGUMENT`（`detail.reason: 'OUTSIDE_ALLOWED_DIRS'`）で断る。読む・書く・ディレクトリを作るより前に確かめる
- 設定しないとき、起動時に標準エラーへ 1 行、制限していないことを書く
- README（英語・日本語）に「読み書きできる場所」の節を足す。`SECURITY.md` を置く

### 変わる振る舞い

| 場面 | 0.33.1 | この変更の後 |
| --- | --- | --- |
| `PDF_WRITER_ALLOWED_DIRS` を設定しない | どのパスも読み書きする | 同じ（起動時の標準エラーに 1 行が増える） |
| `PDF_WRITER_ALLOWED_DIRS=/work` で、`attachmentPath: "/etc/passwd"` | （環境変数なし） | `INVALID_ARGUMENT`（`OUTSIDE_ALLOWED_DIRS`、`detail.argument: "attachmentPath"`）。出力は書かない |
| 同じ設定で、`outputPath: "/home/u/.zshrc"` | （環境変数なし） | 同上（`detail.argument: "outputPath"`）。入力も読まない |
| 同じ設定で、`/work/link.txt` が `/etc/passwd` へのシンボリックリンク | （環境変数なし） | 同上（実際のパスで確かめる） |
| 同じ設定で、`fontPath: "/System/Library/Fonts/…"` | （環境変数なし） | 同上。フォントのディレクトリも一覧に書く必要がある |

### 変わらない振る舞い

- 環境変数を設定しないときの、20 ツールの結果とエラー（既存のテスト全件の期待値を変えない）
- `zPath` の検査（絶対パス・`..` の拒否）。SDK がハンドラより前に拒む入力検証のまま
- 環境変数 `PDF_WRITER_FONT` のパス。サーバーを起動した人が書いた値なので、一覧の検査をかけない（「人が判断すること」の 4）
- `tools/list` の `inputSchema`（`registry.test.ts`）

### 対象外

1. **確かめてから読み書きするまでの間に、パスが指す先を差し替えられること。** 同じマシンで別のプロセスを動かせる相手を想定した対策で、この変更の想定（LLM が渡す引数）の外です
2. **MCP の roots**（クライアントが `roots/list` で伝えるディレクトリ）を許可の一覧に使うこと。「人が判断すること」の 5
3. **pdf-reader-mcp・pdf-verify-mcp の `file_path`。** 同じ仕組みを family でそろえるかは、この変更の後に決めます
4. **HTTP に公開したときの認証。** このサーバーは stdio だけを持ちます。README に書きます
5. **添付できるファイルの種類や名前の制限**（`.env` や鍵のファイルを名前で断る、など）。名前では中身を区別できないので、場所で限定します

## Capabilities

- `allowed-dirs`（新規。kind: common。ADDED: 001〜004）

20 ツールのパスの引数に共通する振る舞いなので、`kind: common` にします。`common-errors` に足す案もありますが、エラーの形ではなく「どのパスを受け取るか」の定めなので、分けます。

## エラーの形

```json
{
  "code": "INVALID_ARGUMENT",
  "error": "attachmentPath \"/etc/passwd\" is outside the directories this server may use.",
  "retryable": true,
  "hint": "This server is started with PDF_WRITER_ALLOWED_DIRS, and only reads and writes files inside the directories listed there. Use a path inside one of them, or ask the operator to add the directory.",
  "detail": { "reason": "OUTSIDE_ALLOWED_DIRS", "argument": "attachmentPath", "path": "/etc/passwd", "allowedDirs": ["/work"] }
}
```

`detail.reason` に `OUTSIDE_ALLOWED_DIRS` を足します（`src/errors.ts` の `ErrorDetail.reason`）。`detail.path` は渡された文字列で、シンボリックリンクを解いた先は書きません。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| ALLOWED-DIRS-001〜004 | `tests/allowed-dirs.test.ts`（新規）。一時ディレクトリに「許可した場所」と「外」を作り、環境変数を設定してツールのハンドラを呼ぶ。読まないことは、外に置いた目印の文字列が出力の PDF のバイト列に無いことで、書かないことは、外のパスにファイルができていないこと・既存のファイルのバイト列が変わっていないことで確かめる。シンボリックリンクは `fs.symlink` で作る（作れない環境では飛ばす）。フォントは描画しないので、`TEST_FONT_PATH` 無しで通る。**実装の前に落ちることを確かめる** |
| 変わらないこと | 既存のテスト全件（`TEST_FONT_PATH` あり・なしの両方）。環境変数を設定しないまま走らせ、期待値を変えない |
| 報告の再現キット | 実装の後、この変更の dist を `PDF_WRITER_ALLOWED_DIRS=/tmp` で `supergateway` に載せ、報告の `poc.py` が `NOT TRIGGERED`（終了コード 1）になることを手元で確かめる。環境変数なしでは `TRIGGERED` のままであることも記録する（CI には入れない） |
| 公開の後 | `npx` で公開版を別のフォルダーに入れ、環境変数を設定して `attach_file` に外のパスを渡す |
| CI の一覧 | typecheck・test・lint・`openspec validate --all`・`spec-ids check` |

## 仕様の確認

この変更は PDF の規格に関わらないので、pdf-spec-mcp では引いていません。出力の PDF の中身は変わりません。

## 人が判断すること

### 判断の結果（2026-12-12、プロジェクトのスレッドで）

- 1（設定しないときの既定）: **別の案 A を採る**。設定を必須にし、設定が無ければパスを伴う呼び出しを断る。起動時に強い告知を出す。「出力をどこに作るかは利用者が決めるもの」という考えから。告知は標準エラーと `initialize` の `instructions` の先頭の両方に出す（005）。サーバーは起動させる（起動を失敗させると、クライアントからは理由が見えないため）
- 2: 案のとおり（`PDF_WRITER_ALLOWED_DIRS`、OS のパスの区切り文字）。加えて、設定ファイル `$XDG_CONFIG_HOME/pdf-agent-stack/config.json` の `allowedDirs` も読む（plugin のホストは環境変数を渡さないため）。環境変数が優先する
- 3〜6: 案のとおり（`fontPath` も検査し、`PDF_WRITER_FONT` は検査しない）
- 7（版）: 0.34.0。CHANGELOG の先頭に移行の手順を置く
- 8（公開の時期）: 案 A。手元のブランチで実装まで済ませ、publish と同時に push する
- 決まった順: Zod の引数の検査を先に返し、パスの検査はその後、読む・書くより前（既存の `registry.test.ts` の期待のため）
- `approved`・`pr` は、PR を作るときに人が書く

### 1. 設定しないときの既定

案は、今のまま（制限しない）にして、起動時の標準エラーと README で知らせることです。既定で断ると、`npx` で起動している既存の利用者は、環境変数を足すまで全ツールが使えなくなります。

別の案 A: 設定しないときは全部断る（公式の filesystem サーバーと同じ考え方）。最も安全ですが、破壊的な変更で、版は 1.0.0 か、少なくとも CHANGELOG の先頭に移行の手順が要ります。

別の案 B: 設定しないときは、OS の一時ディレクトリとホームの下だけを許す。鍵のファイルはホームの下にあるので、報告の経路は残ります。

報告者は「修正」を求めています。案のままでは、設定しない利用者には報告の再現キットが通り続けます。返信で、stdio を前提にしていること、限定する手段を足したことを伝える形になります。

### 2. 環境変数の名前と書き方

案は `PDF_WRITER_ALLOWED_DIRS`、区切りは OS のパスの区切り文字（`PATH` と同じ）です。

別の案: カンマ区切り。パスにカンマを含むディレクトリを書けません。

### 3. 一覧の項目が使えないとき

案は、相対パス・存在しないパス・ディレクトリでないパスの項目を、どのパスも含まないものとして扱い、起動時の標準エラーに書くことです（許可が増える方向には働きません）。使える項目が 1 つも無ければ、パスの引数はすべて断られます。

別の案: 起動を失敗させる。設定の誤りにすぐ気づけますが、クライアントの側では「サーバーが起動しない」としか見えません。

### 4. `fontPath` と `PDF_WRITER_FONT`

案は、引数の `fontPath` には検査をかけ、環境変数 `PDF_WRITER_FONT` にはかけないことです。引数は LLM が渡し、環境変数はサーバーを起動した人が書きます。フォントのファイルはフォントとして読めなければ失敗するので、鍵のファイルの中身が出力に入る経路は分かっていませんが、パスの引数の扱いを 1 つにそろえます。

別の案: `fontPath` は対象から外す。OS のフォントのディレクトリを一覧に書かなくて済みます。

### 5. MCP の roots を使うか

案は、この変更では使わないことです。roots はクライアントが申告する値で、申告しないクライアントもあります。環境変数は、サーバーを起動した人が決めます。

別の案: 環境変数が無いとき、クライアントが roots を返せばそれを一覧にする。クライアントごとの違いを測ってから決めたいので、別の変更にします。

### 6. `detail.allowedDirs` を応答に書く

案は、書くことです。LLM が、許可された場所のパスで呼び直せます（`retryable: true` と合います）。

別の案: 書かない。許可したディレクトリのパスを LLM に見せたくない場合です。

### 7. 版

案は 0.34.0（minor）です。環境変数を設定しない利用者の動作は、起動時の標準エラーの 1 行だけが変わります。

### 8. 公開の時期と PR

このリポジトリは公開です。この提案を push すると、報告の内容が修正の公開より前に読める状態になります。動作はソースと README から読み取れる内容ですが、報告者は「修正が出るまで詳細を公開しない」と書いています。

- 案 A: 提案と実装を手元のブランチで進め、承認の後、実装まで済ませてから 1 本の PR で push する
- 案 B: GitHub の Security Advisory を下書きで作り、その非公開のフォークで PR を進める（報告者を招待できる）
- 案 C: いつもどおり、提案の PR を先に push する

このチャットでは、ファイルを作業ツリーに置いただけで、ブランチの作成・commit・push はしていません。
