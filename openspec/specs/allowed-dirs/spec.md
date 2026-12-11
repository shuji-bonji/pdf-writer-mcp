---
spec_id: WRITER
kind: common
introduced_by: allowed-dirs
---
# allowed-dirs Specification

## Purpose

20 ツールに共通する、読み書きしてよいディレクトリの決め方を定めます。writer はパスの引数で渡されたファイルを読み、出力を書きます。どこを読み、どこに書くかは利用者が起動時に決めるもので、LLM が引数に書いたパスで決まってはいけません。引数のパスがそのまま通ると、手元の任意のファイルを PDF に添付して持ち出されたり（CWE-73）、任意のファイルを上書きされたりします。これを防ぐことが目的です。

読むパス（001）も書くパス（002）も、シンボリックリンクを解いた実際のパスが、許可したディレクトリの中にあるときだけ扱います。断るときは、どの引数のどのパスを断ったかと、許可したディレクトリを返します（003）。許可するディレクトリは、環境変数 `PDF_WRITER_ALLOWED_DIRS`、または設定ファイルの `allowedDirs` に書く必須の設定で、どちらも無ければパスを伴う呼び出しをすべて断ります（004）。既定の場所を推測して書き込むことはしません。設定が無いことは、起動時の標準エラー出力と、クライアントへの説明（`instructions`）の両方で知らせます（005）。

パスの引数が絶対パスであることと `..` を含まないことは、この capability より前に Zod の入力検証で検査しています。ここで定めるのは、その検査を通ったパスが許可したディレクトリの中にあるかどうかです。

## Requirements

### Requirement: SPEC-WRITER-ALLOWED-DIRS-001 許可したディレクトリの外のファイルを読まない

許可するディレクトリ（004）に使える項目が 1 つ以上あるとき、読むパスの引数（`inputPath`・`inputPaths` の各要素・`attachmentPath`・`fontPath`）は、シンボリックリンクを解いた実際のパスが、一覧のどれかのディレクトリ（これも実際のパス）と同じか、その下にあるときだけ読む（SHALL）。そうでなければ、ファイルを開かずに `INVALID_ARGUMENT` を返し、出力を書かない（SHALL）。

#### Scenario: 外のファイルを attachmentPath に渡すと、読まずに断る

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を一時ディレクトリ `A` にして、`A` の中の PDF に、`A` の外にある目印の文字列入りのファイルを `attach_file` で添付する
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_ALLOWED_DIRS`、`detail.argument` は `attachmentPath` で、出力のファイルは無い

#### Scenario: 中に置いたシンボリックリンクが外を指していれば断る

- **WHEN** `A` の中に、`A` の外のファイルを指すシンボリックリンクを置き、そのリンクのパスを `attachmentPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_ALLOWED_DIRS` である

#### Scenario: 名前の前半だけが同じ隣のディレクトリは外とする

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を `<tmp>/work` にして、`<tmp>/work-other/a.pdf` を `rotate_pages` の `inputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.argument` は `inputPath` である

#### Scenario: 中のファイルは今までどおり読む

- **WHEN** `A` の中の PDF に、`A` の中のファイルを `attach_file` で添付する
- **THEN** 失敗せず、結果の `attachments` にその名前がある

### Requirement: SPEC-WRITER-ALLOWED-DIRS-002 許可したディレクトリの外には書かない

許可するディレクトリ（004）に使える項目が 1 つ以上あるとき、書くパスの引数（`outputPath`・`outputDir`）は、実際のパスが一覧のどれかのディレクトリと同じか、その下にあるときだけ書く（SHALL）。まだ無いパスは、存在する最も近い親のディレクトリの実際のパスに、残りの部分をつないで確かめる（SHALL）。外であれば、入力を読まず、ディレクトリを作らず、ファイルを書かずに `INVALID_ARGUMENT` を返す（SHALL）。

#### Scenario: 外の既存のファイルを outputPath に渡しても、上書きしない

- **WHEN** `A` の外に中身のあるファイルを置き、そのパスを `create_text_pdf` の `outputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.argument` は `outputPath` で、そのファイルのバイト列は変わっていない

#### Scenario: 外のまだ無いディレクトリを作らない

- **WHEN** `A` の外の、まだ無いディレクトリの下のパスを `create_text_pdf` の `outputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT` で、そのディレクトリはできていない

#### Scenario: 中に置いたディレクトリへのシンボリックリンクが外を指していれば書かない

- **WHEN** `A` の中に、`A` の外のディレクトリを指すシンボリックリンク `link` を置き、`A/link/out.pdf` を `outputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT` で、外のディレクトリに `out.pdf` はできていない

#### Scenario: 中のまだ無いディレクトリには作って書く

- **WHEN** `A/new/out.pdf`（`A/new` はまだ無い）を `create_text_pdf` の `outputPath` に渡す
- **THEN** 失敗せず、`A/new/out.pdf` ができている

### Requirement: SPEC-WRITER-ALLOWED-DIRS-003 断るときは、どの引数のどのパスかと、許可したディレクトリを返す

001・002 で断るときの本文は、`code` を `INVALID_ARGUMENT`、`detail.reason` を `OUTSIDE_ALLOWED_DIRS` とし、`detail.argument` に引数の名前、`detail.path` に渡された文字列、`detail.allowedDirs` に使える項目の一覧を書く（SHALL）。`error` は引数の名前と渡されたパスを名指し、`hint` に `PDF_WRITER_ALLOWED_DIRS` を書く（SHALL）。シンボリックリンクを解いた先のパスは、本文のどこにも書かない（SHALL）。

#### Scenario: 断った本文に、引数の名前とパスと許可したディレクトリがある

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を `A` にして、`A` の外のパスを `attach_file` の `attachmentPath` に渡す
- **THEN** `detail.argument` は `attachmentPath`、`detail.path` は渡した文字列、`detail.allowedDirs` は `A` の実際のパスの 1 件で、`hint` に `PDF_WRITER_ALLOWED_DIRS` があり、`retryable` は `true` である

#### Scenario: リンクの先のパスを本文に書かない

- **WHEN** `A` の中の、外のファイルを指すシンボリックリンクを `attachmentPath` に渡す
- **THEN** 本文の JSON の文字列に、リンクの先のパスが無い

### Requirement: SPEC-WRITER-ALLOWED-DIRS-004 設定は必須とし、設定が無ければパスを伴う呼び出しを断る

許可するディレクトリは、環境変数 `PDF_WRITER_ALLOWED_DIRS`（OS のパスの区切り文字で区切る）か、それが無いか空のときは設定ファイル（`$XDG_CONFIG_HOME/pdf-agent-stack/config.json`、`XDG_CONFIG_HOME` が無ければ `~/.config`。環境変数 `PDF_AGENT_STACK_CONFIG` で別の場所を指せる）の `allowedDirs`（文字列か、文字列の配列）から読む（SHALL）。どちらにも無いときは、パスの引数を 1 つでも持つ呼び出しを、読まず・書かずに `INVALID_ARGUMENT`（`detail.reason: 'ALLOWED_DIRS_NOT_SET'`、`detail.allowedDirs` は空の配列、`detail.configPath` は見に行った設定ファイル）で断る（SHALL）。パスの引数を持たない呼び出し（作成の 3 ツールを `outputPath`・`fontPath` なしで呼ぶ）は断らない（SHALL）。相対パス・存在しないパス・ディレクトリでないパスの項目は、どのパスも含まない項目として扱う（SHALL）。値があって使える項目が 1 つも無いときは、パスの引数をすべて `OUTSIDE_ALLOWED_DIRS` で断る（SHALL）。環境変数 `PDF_WRITER_FONT` のパスには、この検査をかけない（SHALL）。

#### Scenario: 設定が無いときは、外のファイルを添付せずに断る

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を設定せず、設定ファイルも無いまま、一時ディレクトリの PDF に、別の一時ディレクトリのファイルを `attach_file` で添付する
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `ALLOWED_DIRS_NOT_SET`、`detail.allowedDirs` は空の配列で、出力のファイルは無く、`hint` に `PDF_WRITER_ALLOWED_DIRS` がある

#### Scenario: 設定が無くても、パスを渡さない作成は通る

- **WHEN** 設定が無いまま、`create_text_pdf` を `outputPath` なしで呼ぶ
- **THEN** 失敗せず、base64 の PDF が返る

#### Scenario: 環境変数が無いとき、設定ファイルの allowedDirs を読む

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を設定せず、`PDF_AGENT_STACK_CONFIG` で指した設定ファイルに `{"allowedDirs": ["A"]}` を書いて、`A` の中に `create_text_pdf` で書く
- **THEN** 失敗せず、出力ができている

#### Scenario: 使える項目が無い値では、すべて断る

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を、存在しないパス 1 つにして、一時ディレクトリの PDF を `rotate_pages` の `inputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_ALLOWED_DIRS`、`detail.allowedDirs` は空の配列である

#### Scenario: 複数の項目のどれかの中にあれば通る

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` を `A` と `B` の 2 つにして、`A` の中の PDF を読み、`B` の中へ `outputPath` で書く
- **THEN** 失敗せず、`B` の中に出力ができている

### Requirement: SPEC-WRITER-ALLOWED-DIRS-005 設定が無いことを、起動時とクライアントへの説明で知らせる

許可するディレクトリの設定が無いか、使える項目が 1 つも無いとき、サーバーは起動を止めず（SHALL）、起動時に標準エラーへ、断ることと設定の方法（環境変数の名前と設定ファイルの場所）を書く（SHALL）。`initialize` の応答の `instructions` の先頭にも、パスを伴う呼び出しが断られることと設定の方法を書く（SHALL）。使える項目があるときは、`instructions` にこの文を書かない（SHALL）。

#### Scenario: 設定が無いとき、instructions の先頭で知らせる

- **WHEN** 設定が無いままサーバーを組み立てて `initialize` を受ける
- **THEN** `instructions` は `IMPORTANT — NOT CONFIGURED` で始まり、`PDF_WRITER_ALLOWED_DIRS` と設定ファイルの場所がある

#### Scenario: 設定があれば、知らせる文は無い

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` に一時ディレクトリを設定してサーバーを組み立てる
- **THEN** `instructions` に `NOT CONFIGURED` が無い
