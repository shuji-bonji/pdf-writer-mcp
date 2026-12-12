---
spec_id: WRITER
kind: common
introduced_by: locations
---
# locations Specification

## Purpose
20 ツールに共通する、読んでよい場所と書く場所の決め方を定めます。どこを読み、どこに書くかは利用者が起動時に目的ごとに決めるもので、LLM が引数に書いたパスで決まってはいけません。場所は「入力の置き場所」（`PDF_INPUT_DIRS`・`inputDirs`、読むだけ、複数可）と「出力先」（`PDF_OUTPUT_DIR`・`outputDir`、1 つ）の 2 つで、設定ファイル `~/.config/pdf-agent-stack/config.json` と環境変数の名前を pdf-reader-mcp・pdf-verify-mcp と共有します。s1000d-stack（core 0.32.0）と同じ考え方です。0.34.0 の `allowedDirs`（allowed-dirs）を置き換えます。

## Requirements

### Requirement: SPEC-WRITER-LOCATIONS-001 読んでよい場所の外のファイルを読まない

読むパスの引数（`inputPath`・`inputPaths` の各要素・`attachmentPath`・`fontPath`）が絶対パスのとき、シンボリックリンクを解いた実際のパスが、入力の置き場所か出力先（どちらも実際のパス）と同じか、その下にあるときだけ読む（SHALL）。そうでなければ、ファイルを開かず、出力を書かずに `INVALID_ARGUMENT`（`detail.reason: OUTSIDE_LOCATIONS`、`detail.argument` は引数の名前。配列の要素は `inputPaths/1`）を返す（SHALL）。名前の前半だけが同じ隣のフォルダーは外とする（SHALL）。シンボリックリンクを解いた先のパスは本文に書かない（SHALL）。環境変数 `PDF_WRITER_FONT` のパスには、この検査をかけない（SHALL）。

#### Scenario: 外のファイルを attachmentPath に渡すと、読まずに断る

- **WHEN** 入力の置き場所の中の PDF に、どちらの場所でもないフォルダーのファイルを `attach_file` で添付する
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_LOCATIONS`、`detail.argument` は `attachmentPath` で、出力のファイルは無い

#### Scenario: 中に置いたシンボリックリンクが外を指していれば断る

- **WHEN** 入力の置き場所に、外のファイルを指すシンボリックリンクを置き、そのパスを `attachmentPath` に渡す
- **THEN** `detail.reason` は `OUTSIDE_LOCATIONS` で、本文にリンクの先の名前が無い

#### Scenario: 名前の前半だけが同じ隣のフォルダーは外とする

- **WHEN** 入力の置き場所を `<tmp>/in` にして、`<tmp>/in-other/a.pdf` を `rotate_pages` の `inputPath` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.argument` は `inputPath` である

#### Scenario: inputPaths の要素も 1 つずつ確かめる

- **WHEN** `merge_pdfs` の `inputPaths` の 2 つ目に外のパスを渡す
- **THEN** `detail.argument` は `inputPaths/1` である

#### Scenario: 中のファイルと出力先のファイルは読む

- **WHEN** 出力先の中の PDF に、入力の置き場所の中のファイルを `attach_file` で添付する
- **THEN** 失敗せず、結果にその名前がある

### Requirement: SPEC-WRITER-LOCATIONS-002 読むパスの相対パスは、入力の置き場所と出力先を基準に解決する

読むパスの引数が相対パスのとき、入力の置き場所と出力先のそれぞれを基準に解決し、ファイルがある場所が 1 つだけならそのファイルを読む（SHALL）。2 つ以上で見つかったら `INVALID_ARGUMENT`（`detail.reason: AMBIGUOUS_PATH`、`detail.candidates` に絶対パスの候補）で断る（SHALL）。どこにも無く、どれかの場所で場所の中のシンボリックリンクを通って外に出たなら、`INVALID_ARGUMENT`（`detail.reason: OUTSIDE_LOCATIONS`）で断る（SHALL）。このとき、リンクの先が存在するかは確かめず、リンクの先のパスは本文に書かない（SHALL）。それ以外でどこにも無ければ `DOC_NOT_FOUND`（`detail.reason: NOT_FOUND_IN_LOCATIONS`）を返す（SHALL）。`..` を含む相対パスは `OUTSIDE_LOCATIONS` で断る（SHALL）。

#### Scenario: 相対パスは入力の置き場所と出力先を基準に解決する

- **WHEN** 入力の置き場所に `a.pdf`、出力先に `b.pdf` を置き、`merge_pdfs` に `["a.pdf", "b.pdf"]` を渡す
- **THEN** 失敗せず、出力先に結合した PDF ができている

#### Scenario: 2 か所で見つかる相対パスは候補を示して断る

- **WHEN** 入力の置き場所と出力先に同じ名前の PDF を置き、その名前を `inputPath` に渡す
- **THEN** `detail.reason` は `AMBIGUOUS_PATH` で、`detail.candidates` は 2 つの絶対パスである

#### Scenario: 見つからない相対パスは DOC_NOT_FOUND

- **WHEN** どこにも無い名前を `inputPath` に渡す
- **THEN** `code` は `DOC_NOT_FOUND`、`detail.reason` は `NOT_FOUND_IN_LOCATIONS` である

#### Scenario: .. を含む相対パスは断る

- **WHEN** `../other/a.pdf` を `inputPath` に渡す
- **THEN** `detail.reason` は `OUTSIDE_LOCATIONS` である

#### Scenario: 外を指すシンボリックリンクの相対パスは OUTSIDE_LOCATIONS で断る

- **WHEN** 入力の置き場所に、外のファイルを指すシンボリックリンク `innocent.pdf` を置き、`rotate_pages` の `inputPath` に `innocent.pdf` を渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_LOCATIONS`、`detail.argument` は `inputPath` で、本文にリンクの先の名前もファイルの中身も無い

#### Scenario: 外を指すフォルダーのリンクの下は、ファイルが無くても OUTSIDE_LOCATIONS で断る

- **WHEN** 入力の置き場所に、外のフォルダーを指すシンボリックリンク `linked` を置き、`linked/no-such-file.pdf` を `inputPath` に渡す
- **THEN** `detail.reason` は `OUTSIDE_LOCATIONS` で、本文にリンクの先のフォルダーのパスが無い

### Requirement: SPEC-WRITER-LOCATIONS-003 書くのは出力先の中だけで、既存のファイルは overwrite のときだけ置き換える

出力は、`outputFile`（出力先からの相対パス。`.pdf` で終わる）と、`split_pdf` の `outputFolder`（出力先からの相対パスのフォルダー）にだけ書く（SHALL）。まだ無いフォルダーは作る（SHALL）。絶対パス・`..` を含むパス・`.pdf` で終わらない `outputFile` は `INVALID_ARGUMENT`（`detail.reason: INVALID_OUTPUT_NAME`）で断る（SHALL）。出力先の中のシンボリックリンクをたどると外に出るときは `OUTSIDE_OUTPUT_DIR` で断る（SHALL）。書く先にファイルがあるときは、`overwrite: true` のときだけ置き換え、そうでなければ何も書かずに `OUTPUT_EXISTS` で断る（SHALL）。`split_pdf` は、書く部品のどれか 1 つでも既にあれば、どの部品も書かない（SHALL）。`split_pdf` の `prefix` にフォルダーの区切り（`/`・`\`）は使えない（SHALL）。いずれも、入力を読む前・フォルダーを作る前に断る（SHALL）。

#### Scenario: outputFile は出力先からの相対パスで、まだ無いフォルダーは作る

- **WHEN** `create_text_pdf` に `outputFile: "2026/12/out.pdf"` を渡す
- **THEN** 出力先の下に `2026/12/out.pdf` ができている

#### Scenario: 絶対パスと .. は outputFile に使えない

- **WHEN** 絶対パスか `../other/out.pdf` を `outputFile` に渡す
- **THEN** `detail.reason` は `INVALID_OUTPUT_NAME` で、外にファイルはできていない

#### Scenario: 拡張子が .pdf でない outputFile は断る

- **WHEN** `outputFile: "out.txt"` を渡す
- **THEN** `detail.reason` は `INVALID_OUTPUT_NAME` である

#### Scenario: 出力先の中のリンクが外を指していれば書かない

- **WHEN** 出力先の中に外のフォルダーを指すリンク `link` を置き、`outputFile: "link/out.pdf"` を渡す
- **THEN** `detail.reason` は `OUTSIDE_OUTPUT_DIR` で、外のフォルダーに `out.pdf` はできていない

#### Scenario: 既存のファイルは overwrite が無ければ置き換えない

- **WHEN** 出力先に既にあるファイルの名前を `outputFile` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTPUT_EXISTS` で、ファイルの中身は変わっていない

#### Scenario: overwrite が true なら置き換える

- **WHEN** 既にあるファイルの名前を `outputFile` に渡し、`overwrite: true` を付ける
- **THEN** 失敗せず、そのファイルは新しい PDF になっている

#### Scenario: split_pdf は outputFolder に書き、既存の部品があれば何も書かない

- **WHEN** `split_pdf` を `outputFolder: "parts"` で 2 回呼ぶ
- **THEN** 1 回目は `parts/<入力名>-part1.pdf` を書き、2 回目は `detail.reason` が `OUTPUT_EXISTS`、`detail.argument` が `outputFolder` で断る

#### Scenario: split_pdf の prefix にフォルダーの区切りは使えない

- **WHEN** `split_pdf` に `prefix: "../other/x"` を渡す
- **THEN** `code` は `INVALID_ARGUMENT` で、外にファイルはできていない

### Requirement: SPEC-WRITER-LOCATIONS-004 設定は必須とし、無ければパスを伴う呼び出しを断る

入力の置き場所は環境変数 `PDF_INPUT_DIRS`（OS のパスの区切り文字で区切る）か設定ファイルの `inputDirs`、出力先は `PDF_OUTPUT_DIR` か `outputDir` から読む（SHALL）。環境変数があれば設定ファイルより優先する（SHALL）。どちらも使える項目が無いときは、読むパスを `INVALID_ARGUMENT`（`detail.reason: LOCATIONS_NOT_SET`、`detail.inputDirs` は空の配列、`detail.configPath` は見に行った設定ファイル）で断る（SHALL）。出力先が無いときは、`outputFile`・`outputFolder` を `OUTPUT_DIR_NOT_SET` で断る（SHALL）。パスの引数を持たない呼び出し（作成の 3 ツールを `outputFile`・`fontPath` なしで呼ぶ）は断らず、base64 で返す（SHALL）。

#### Scenario: どちらも無ければ、読むパスを断る

- **WHEN** 設定が無いまま `rotate_pages` に絶対パスを渡す
- **THEN** `detail.reason` は `LOCATIONS_NOT_SET`、`detail.inputDirs` は空の配列で、`hint` に `PDF_INPUT_DIRS` がある

#### Scenario: 出力先が無ければ outputFile を断る

- **WHEN** 出力先を設定せず、`create_text_pdf` に `outputFile` を渡す
- **THEN** `detail.reason` は `OUTPUT_DIR_NOT_SET` で、`hint` に `PDF_OUTPUT_DIR` がある

#### Scenario: 設定が無くても、パスを渡さない作成は通る

- **WHEN** 設定が無いまま、`create_text_pdf` を `outputFile` なしで呼ぶ
- **THEN** 失敗せず、base64 の PDF が返る

#### Scenario: 環境変数が無いとき、設定ファイルの inputDirs と outputDir を読む

- **WHEN** 環境変数を設定せず、設定ファイルに `inputDirs` と `outputDir` を書いて、相対パスで読み `outputFile` に書く
- **THEN** 失敗せず、出力先に出力ができている

#### Scenario: 入力の置き場所は複数書ける

- **WHEN** `PDF_INPUT_DIRS` に 2 つのフォルダーを書き、2 つ目の中の PDF を読む
- **THEN** 失敗しない

### Requirement: SPEC-WRITER-LOCATIONS-005 設定が無いことと 0.34.0 の allowedDirs を、起動時とクライアントへの説明で知らせる

読める場所が 1 つも無いとき、サーバーは起動を止めず（SHALL）、起動時の標準エラーと `initialize` の応答の `instructions` の先頭（`IMPORTANT — NOT CONFIGURED`）に、断ることと設定の方法（環境変数の名前と設定ファイルの場所）を書く（SHALL）。読める場所があるときは、`instructions` にこの文を書かない（SHALL）。0.34.0 の `PDF_WRITER_ALLOWED_DIRS` と `allowedDirs` は、読める場所としても書く場所としても扱わず（SHALL）、書かれていれば起動時の標準エラーに、使わないことと移す先を書く（SHALL）。

#### Scenario: 設定が無いとき、instructions の先頭で知らせる

- **WHEN** 設定が無いままサーバーを組み立てて `initialize` を受ける
- **THEN** `instructions` は `IMPORTANT — NOT CONFIGURED` で始まり、`PDF_INPUT_DIRS` と設定ファイルの場所がある

#### Scenario: 設定があれば、知らせる文は無い

- **WHEN** 入力の置き場所と出力先を設定してサーバーを組み立てる
- **THEN** `instructions` に `NOT CONFIGURED` が無い

#### Scenario: 0.34.0 の allowedDirs は読み替えず、起動時に警告する

- **WHEN** `PDF_WRITER_ALLOWED_DIRS` だけを設定して、その中の PDF を `rotate_pages` に渡す
- **THEN** `detail.reason` は `LOCATIONS_NOT_SET` で、起動時の文に `no longer read` がある

### Requirement: SPEC-WRITER-LOCATIONS-006 公開する引数は outputFile と outputFolder で、任意の書き先を取らない

`tools/list` の inputSchema に `outputPath`・`outputDir`（任意の絶対パスの書き先）を出さない（SHALL）。渡されたら、宣言に無いキーとして断り、何も書かない（SHALL）。そのときの誤り文は、`outputFile` を持つツールの `outputPath`、`outputFolder` を持つツールの `outputDir` について、0.35.0 で外したことと代わりの引数の名前を書く（SHALL）。ほかの宣言に無いキーは `Unrecognized key: "<名前>"` とする（SHALL）。パスを取る引数は `inputPath`・`inputPaths`・`attachmentPath`・`fontPath`・`outputFile`・`outputFolder` だけで、どれも 001〜003 の検査を通る（SHALL）。

#### Scenario: outputPath と outputDir は tools/list に無い

- **WHEN** `tools/list` を読む
- **THEN** どのツールの inputSchema にも `outputPath`・`outputDir` が無い

#### Scenario: outputPath を渡すと断る

- **WHEN** `create_text_pdf` に絶対パスの `outputPath` を渡す
- **THEN** `code` は `INVALID_ARGUMENT` で、そのパスにファイルはできていない

#### Scenario: パスらしい引数は、すべて検査の一覧にある

- **WHEN** `tools/list` の inputSchema から、名前に path・dir・file・folder を含む引数を集める
- **THEN** 集めた名前は検査の一覧（`PUBLIC_PATH_ARGUMENTS`）と一致する

#### Scenario: outputPath を渡すと outputFile を案内する

- **WHEN** MCP の `tools/call` で `create_text_pdf` に `outputPath` を渡す
- **THEN** `isError` は true で、本文に `"outputPath" was removed in 0.35.0` と `"outputFile"` があり、そのパスにファイルはできていない

#### Scenario: split_pdf に outputDir を渡すと outputFolder を案内する

- **WHEN** MCP の `tools/call` で `split_pdf` に `outputDir` を渡す
- **THEN** `isError` は true で、本文に `"outputDir" was removed in 0.35.0` と `"outputFolder"` がある

#### Scenario: ほかの宣言に無いキーは今までどおり Unrecognized key

- **WHEN** MCP の `tools/call` で `create_text_pdf` に宣言に無い `noSuchKey` を渡す
- **THEN** `isError` は true で、本文に `Unrecognized key: "noSuchKey"` がある
