## MODIFIED Requirements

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
