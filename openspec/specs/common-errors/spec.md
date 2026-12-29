---
spec_id: WRITER
kind: common
introduced_by: family-error-contract
---
# common-errors Specification

## Purpose

20 ツールに共通する、失敗の返し方を定めます。エラー応答の形を PDF family で 1 つにそろえ、受け側が reader・verify・spec と同じ読み方で writer のエラーを読めるようにすることが目的です。ツール結果 `isError: true` の本文は PDF family の規約（pdf-agent-stack `docs/specs/06` §2.3）の平らな形にし、`retryable` を `code` ごとに決めた 1 つの値で必ず書き、`error`・`hint`・`next_actions[].reason` を英語で書きます。
writer 固有のガード（`SIGNED_PDF`・`TAGGED_PDF`・`FONT_REQUIRED`・`FONT_NOT_FOUND`・`MISSING_GLYPH`）は、フラグや引数を変えれば同じ編集が通るので `retryable: true` です。ガードの多くは `next_actions` に、解除のフラグや引数の例を載せます。受け側の Skill（pdf-publish など）は `next_actions[].action` と `example` で再試行を組み立てるので、これらの値は変えません。SDK がハンドラより前に拒む入力検証の失敗（相対パス・宣言に無いキーなど）は、この capability の対象外です（§2.11）。

## Requirements

### Requirement: SPEC-WRITER-COMMON-ERRORS-001 エラー応答の本文は family の平らな形にする

20 ツールのハンドラが返す失敗は、ツール結果の `isError: true` で返し、`content` の text を JSON のオブジェクトにする（SHALL）。最上位には `error`（空でない文字列）・`code`（文字列）・`retryable`（真偽値）を必ず書き、任意で `hint`（文字列）・`next_actions`（`{ action, reason, example? }` の配列）・`detail`（オブジェクト）を書く（SHALL）。最上位にこれ以外の項目を置かない（SHALL）。根拠は pdf-agent-stack `docs/specs/06` §2.3。

#### Scenario: 存在しないパスのエラーが形どおり

- **WHEN** `rotate_pages` に存在しない絶対パスを渡す
- **THEN** `isError` が `true` で、本文の `code` は `DOC_NOT_FOUND`、`error` は空でない文字列、`retryable` は真偽値、最上位の項目は `error`・`code`・`retryable`・`hint`・`next_actions`・`detail` のどれか

#### Scenario: PDF でないファイルのエラーが形どおり

- **WHEN** `rotate_pages` に中身が英文のテキストのファイルを渡す
- **THEN** `code` は `INVALID_PDF` で、`retryable` は真偽値

#### Scenario: 故障のエラーも形どおり

- **WHEN** ハンドラの中で `PdfWriterError` でない例外が投げられる
- **THEN** `code` は `INTERNAL_ERROR`、`error` は例外の文、`retryable` は `false`

### Requirement: SPEC-WRITER-COMMON-ERRORS-002 retryable は code ごとに 1 つの値にする

`retryable` は、引数・フラグ・環境を変えれば同じ文書についての同じ処理が成功しうるかを表し、`code` ごとに 1 つの値に決める（SHALL）。`INVALID_ARGUMENT`・`FONT_REQUIRED`・`FONT_NOT_FOUND`・`MISSING_GLYPH`・`SIGNED_PDF`・`TAGGED_PDF`・`FILE_TOO_LARGE` は `true`、`DOC_NOT_FOUND`・`INVALID_PDF`・`ENCRYPTED_PDF`・`UNSUPPORTED_PDF_FEATURE`・`INTERNAL_ERROR` は `false` にする（SHALL）。

#### Scenario: 存在しないパスは再試行できない

- **WHEN** `rotate_pages` に存在しない絶対パスを渡す
- **THEN** `retryable` は `false`

#### Scenario: 文書の所見は再試行できない

- **WHEN** `rotate_pages` に 0 バイトのファイルを渡す
- **THEN** `code` は `INVALID_PDF`、`retryable` は `false`

#### Scenario: フラグで解けるガードは再試行できる

- **WHEN** 日本語の本文を、フォントを渡さずに `create_text_pdf` に渡す
- **THEN** `code` は `FONT_REQUIRED`、`retryable` は `true`

#### Scenario: すべての code に値が決まっている

- **WHEN** サーバーが返しうる `code` を 1 つずつ確かめる
- **THEN** どの `code` にも `retryable` の値が 1 つ決まっている

#### Scenario: 大きさの上限は環境変数で変えられるので再試行できる

- **WHEN** 大きさの上限を超える PDF を `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`

### Requirement: SPEC-WRITER-COMMON-ERRORS-003 文の項目は英語で書き、分岐に使う値は変えない

エラーの本文の `error`・`hint`・`next_actions[].reason` は英語で書く（SHALL）。ただし `error` が原因として名指す入力の字（`"<字>" (U+XXXX)` の `<字>`。`FONT_REQUIRED`・`MISSING_GLYPH`）は入力をそのまま引いたもので、英語で書く対象に含めない。受け側が分岐と再試行に使う `next_actions[].action` の値（`retry_with_preserveSignatures`・`retry_with_allowBreakingSignatures`・`retry_with_allowBreakingTags`・`retry_with_fontPath`・`retry_with_onMissingGlyph`・`verify_file_path`）と `example` は変えない（SHALL）。

#### Scenario: next_actions の reason は英語

- **WHEN** `NEXT_ACTIONS` の 6 つの手を 1 つずつ作る
- **THEN** どの `reason` にも、かな・漢字が無い

#### Scenario: next_actions の action と example は変わらない

- **WHEN** `NEXT_ACTIONS` の 6 つの手を 1 つずつ作る
- **THEN** `action` と `example` は 0.23.2 と同じ値

#### Scenario: フォントが要るときの本文はすべて英語

- **WHEN** 日本語の本文を、フォントを渡さずに `create_text_pdf` に渡す
- **THEN** 本文の `error`（名指した入力の字を除く）・`hint`・`next_actions[].reason` にかな・漢字が無く、`next_actions[0].action` は `retry_with_fontPath`

### Requirement: SPEC-WRITER-COMMON-ERRORS-006 出力先に書けないときは INVALID_ARGUMENT にし、出力のパスを名指す

出力のファイルを書けない（親のフォルダーを作れない・ファイルを書けない）ときは、`INTERNAL_ERROR` ではなく `INVALID_ARGUMENT`（`retryable: true`）を返す（SHALL）。`error` は出力のパス（0.35.0 からは、`outputFile` を出力先に照らして解決した絶対パス）を名指し、`detail` に `reason`（`PERMISSION_DENIED`・`NOT_A_DIRECTORY`・`IS_A_DIRECTORY`・`READ_ONLY_FILESYSTEM`・`NO_SPACE`・`FILESYSTEM_ERROR` のどれか）・`path`（出力のパス）・`cause`（元の例外の文）を書く（SHALL）。全書き直しで入力を組み直せなかったときは、`code` を `INVALID_PDF` のまま、`error` で入力と出力の両方のパスを名指し、`detail` に `inputPath`・`outputPath` を書く（SHALL）。入力のパスを「書けなかった」と名指さない（SHALL）。

#### Scenario: 出力のフォルダーの位置にファイルがある

- **WHEN** 出力先の中の通常のファイル `<file>` の下（`<file>/out.pdf`）を `outputFile` にして `rotate_pages` を呼ぶ
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `NOT_A_DIRECTORY`、`detail.path` は解決した出力のパス、`error` にそのパスがある

#### Scenario: 出力のフォルダーに書く権限が無い

- **WHEN** 出力先の中の、書く権限の無いフォルダーの下を `outputFile` にして `rotate_pages` を呼ぶ（root で走るときは飛ばす）
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `PERMISSION_DENIED`

#### Scenario: 入力を組み直せないときは両方のパスを名指す

- **WHEN** `/Resources` の無いページを持つ文書を、別の `outputFile` にして `set_metadata` に渡す
- **THEN** `code` は `INVALID_PDF`、`error` は `Cannot rewrite` で始まって入力と出力の両方のパスを含み、`detail.outputPath` は解決した出力のパス

### Requirement: SPEC-WRITER-COMMON-ERRORS-007 字が原因の失敗は、原因の字を detail に機械が読める形で書く

`FONT_REQUIRED` と `MISSING_GLYPH` の本文の `detail` に、`characters`（原因の字の `U+XXXX` の文字列の配列。16 進は大文字で 4 桁以上。重複なしで、入力に出てきた順）と `count`（原因の字の重複なしの数）を書く（SHALL）。`characters` には最初の 1,000 字までを入れ、`count` は常に全体の数にする（SHALL）。`error` の文が最初の 10 字で切れる場合も、`characters` は 11 字目以降を含む（SHALL）。`error`・`code`・`retryable`・`next_actions` はこの要求で変えない（SHALL）。根拠は pdf-agent-stack `docs/specs/06` §2.3（`detail` はサーバ固有の補足。文の項目は版で変わる）。

#### Scenario: MISSING_GLYPH の原因の字を detail に書く

- **WHEN** `create_text_pdf` に `A\u0085B\u0001` を `fontPath` なしで渡す
- **THEN** `code` は `MISSING_GLYPH`、`detail` は `{ "characters": ["U+0085", "U+0001"], "count": 2 }`

#### Scenario: FONT_REQUIRED の原因の字を detail に書く

- **WHEN** `create_text_pdf` に `日本日語` を `fontPath` なしで渡す
- **THEN** `code` は `FONT_REQUIRED`、`detail` は `{ "characters": ["U+65E5", "U+672C", "U+8A9E"], "count": 3 }`

#### Scenario: 文が 10 字で切れても detail には全部入る

- **WHEN** `create_text_pdf` に異なる漢字 12 字を `fontPath` なしで渡す
- **THEN** `error` は `and 2 more` で終わり、`detail.characters` は 12 個、`detail.count` は 12

#### Scenario: 1,000 字を超えると characters を切り、count は全体の数

- **WHEN** `create_text_pdf` に異なる漢字 1,200 字を `fontPath` なしで渡す
- **THEN** `detail.characters` は 1,000 個、`detail.count` は 1,200

#### Scenario: サーバーの応答の本文にも detail が載る

- **WHEN** MCP の `tools/call` で `create_text_pdf` に `日本語の本文` をフォントなしで渡す
- **THEN** 本文の `detail.characters` の先頭は `U+65E5`、`detail.count` は 5

### Requirement: SPEC-WRITER-COMMON-ERRORS-008 フォームの引数の誤りは INVALID_ARGUMENT にし、使える名前と選択肢を detail に書く

`fill_form` の `fields` と `tag_form_fields` の `labels` が文書のフォームと合わないときは、`INVALID_ARGUMENT`（`retryable: true`）を返し、出力のファイルを作らない（SHALL）。`detail.reason` に理由（`UNKNOWN_FIELD`・`VALUE_TYPE_MISMATCH`・`UNKNOWN_OPTION`・`FIELD_NOT_FILLABLE`）、`detail.field` に渡された名前を書く（SHALL）。`UNKNOWN_FIELD` は `detail.availableFields`（`{ name, kind }` の配列）、`UNKNOWN_OPTION` は `detail.availableOptions`（文字列の配列）を持ち、どちらも最初の 1,000 件までで、全体の数を `detail.count` に書く（SHALL）。`error` の文は変えない（SHALL）。

#### Scenario: fill_form に無いフィールド名を渡すと、使える名前を detail に書く

- **WHEN** フィールドが `user.name`（text）・`agree`（checkbox）・`plan`（dropdown）・`color`（radio）の文書に、`fill_form` の `fields` を `{ "__probe__": "x" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `UNKNOWN_FIELD`、`detail.field` は `__probe__`、`detail.availableFields` は `[{ "name": "user.name", "kind": "text" }, { "name": "agree", "kind": "checkbox" }, { "name": "plan", "kind": "dropdown" }, { "name": "color", "kind": "radio" }]`、`detail.count` は 4 で、出力のファイルは無い

#### Scenario: 種類に合わない値は VALUE_TYPE_MISMATCH

- **WHEN** 同じ文書に、`fill_form` の `fields` を `{ "agree": "maybe" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `VALUE_TYPE_MISMATCH`、`detail.field` は `agree`

#### Scenario: 選択肢に無い値は、選択肢を detail に書く

- **WHEN** 同じ文書に、`fill_form` の `fields` を `{ "plan": "__none__" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `UNKNOWN_OPTION`、`detail.field` は `plan`、`detail.availableOptions` は `plan` の選択肢の表示名の配列、`detail.count` はその数

#### Scenario: 署名フィールドに値を渡すと FIELD_NOT_FILLABLE

- **WHEN** 署名フィールドを持つ文書に、`fill_form` の `fields` でその署名フィールドの名前を渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FIELD_NOT_FILLABLE`、`detail.field` はその名前

#### Scenario: tag_form_fields の labels に無いフィールド名を渡したときも同じ

- **WHEN** 最初の Scenario の文書に、`tag_form_fields` の `labels` を `{ "__probe__": "x" }` で渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `UNKNOWN_FIELD`、`detail.field` は `__probe__`、`detail.availableFields` は最初の Scenario と同じ配列

### Requirement: SPEC-WRITER-COMMON-ERRORS-009 入力の PDF の大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く

編集のツールが開く入力の PDF の大きさの上限は、環境変数 `PDF_WRITER_MAX_FILE_SIZE_MB`（単位は MiB = 1,048,576 バイト）の値にし、設定が無いとき・正の数でない値のときは 200 MiB（209,715,200 バイト）にする（SHALL）。上限を超える PDF は、中身を読む前に `FILE_TOO_LARGE` で断り、出力のファイルを作らない（SHALL）。ただし、範囲ごとに読む 4 ツールの増分更新は SPEC-WRITER-INCREMENTAL-UPDATE-005 に従う。`error` に大きさと上限をバイト数（3 桁ごとのコンマ）で書いて MiB の概数を括弧で添え、`hint` に環境変数の名前を書き、`detail` に `sizeBytes`・`limitBytes`・`envVar` を、`next_actions` に `raise_size_limit`（`example.env` に、この入力が通る値）を書く（SHALL）。

#### Scenario: 上限を超える PDF は、大きさと上限をバイト数で書く

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `set_metadata` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`、`detail` は `{ "sizeBytes": ファイルのバイト数, "limitBytes": 1048576, "envVar": "PDF_WRITER_MAX_FILE_SIZE_MB" }`、`error` は `1,048,576 bytes (1 MiB)` とファイルのバイト数をコンマで区切った数を含み、`hint` は `PDF_WRITER_MAX_FILE_SIZE_MB` を含み、出力のファイルは無い

#### Scenario: 上限を 1 バイトだけ超える PDF でも、文の中の大きさと上限は別の数になる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1,048,577 バイトの PDF を `set_metadata` に渡す
- **THEN** `error` は `1,048,577 bytes` と `1,048,576 bytes` の両方を含み、`next_actions` の `raise_size_limit` の `example.env` は `{ "PDF_WRITER_MAX_FILE_SIZE_MB": "2" }`

#### Scenario: 案内された値にすると同じ PDF を編集できる

- **WHEN** 上のエラーの `example.env` の値を `PDF_WRITER_MAX_FILE_SIZE_MB` に設定して、同じ PDF を `set_metadata` に渡す
- **THEN** エラーにならず、出力のファイルができる

#### Scenario: 設定が無いときの上限は 200 MiB

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を設定しない
- **THEN** 上限は 209715200 バイト

#### Scenario: 正の数でない値は既定として扱う

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `abc`・`0`・`-5`・空文字列のそれぞれにする
- **THEN** 上限は 209715200 バイト

### Requirement: SPEC-WRITER-COMMON-ERRORS-010 merge_pdfs は入力の大きさの合計にも上限を当てる

`merge_pdfs` は、`inputPaths` のファイルの大きさの合計にも SPEC-WRITER-COMMON-ERRORS-009 の上限を当て、合計が上限を超えるときは、どのファイルの中身も読む前に `FILE_TOO_LARGE` で断る（SHALL）。このときの `detail` は、`sizeBytes` に合計を書き、`reason` に `TOTAL_INPUT_SIZE` を、`argument` に `inputPaths` を足す（SHALL）。1 つのファイルが単独で上限を超えるときは、009 の応答（`reason` なし）にする（SHALL）。使うメモリーが入力の合計とともに増えるためである（199 MiB の PDF を 2 つ渡して約 925 MiB）。

#### Scenario: 1 つずつは上限の内でも、合計が超えれば断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、0.6 MiB の PDF を 2 つ `merge_pdfs` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は `TOTAL_INPUT_SIZE`、`detail.argument` は `inputPaths`、`detail.sizeBytes` は 2 つの大きさの合計、`detail.limitBytes` は 1048576、`error` は合計であることを書き、出力のファイルは無い

#### Scenario: 合計が上限の内なら結合できる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `2` にして、同じ 2 つの PDF を `merge_pdfs` に渡す
- **THEN** エラーにならず、出力のファイルができる

#### Scenario: 1 つが単独で上限を超えるときは、そのファイルについて断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF と小さい PDF を `merge_pdfs` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は無く、`detail.sizeBytes` は上限を超えたファイルの大きさ

### Requirement: SPEC-WRITER-COMMON-ERRORS-012 配列の配置は、SubFilter ごとの条文で 3 つに分ける

読めた配列は、次の順で分ける（SHALL）。

1. どれかの組で、開始位置 + 長さがファイルの長さを超えるなら `doesNotFit`（§12.8.1、Table 255）。
2. SubFilter が `adbe.pkcs7.detached`・`adbe.pkcs7.sha1`（§12.8.3.3.1）、`ETSI.CAdES.detached`（§12.8.3.4.2、ETSI EN 319 142-1 §6.3 k）、`ETSI.RFC3161`（§12.8.5.2、同 §5.4.3）で組が 2 つ `[a0 a1 b0 b1]` なら、オフセット `a0 + a1` が `<`、`b0 - 1` が `>` のとき `fits`、そうでなければ `doesNotFit`。
3. それ以外は `notChecked`。

`b0 + b1` がファイルの長さと等しいことは求めない（SHALL。§12.8.1 の複数の署名）。ダイジェストは計算しない（SHALL）。

#### Scenario: 全体を書き直したファイルの配列は doesNotFit

- **WHEN** `ETSI.CAdES.detached` の署名を持つ文書を、署名の範囲を保たずに全体を書き直したファイル（`selfmade-pades-lta.pdf` を `qpdf in.pdf out.pdf` で書き直したもの）を数える
- **THEN** `found` は 1 以上で、`doesNotFit` は `found` と同じ

#### Scenario: 範囲がファイルの外を指す配列は doesNotFit

- **WHEN** `/ByteRange [0 1022 4862 6654]` を持つ 6,706 バイトのファイル（veraPDF コーパスの `6-1-12-t01-pass-a.pdf`）を数える
- **THEN** `found` は 1、`doesNotFit` は 1

#### Scenario: 署名したままのファイルの配列は fits

- **WHEN** `selfmade-pades-lta.pdf` と `dss-pades-5sigs-doctimestamp.pdf` を数える
- **THEN** どちらも `doesNotFit` と `notChecked` は 0 で、`fits` は `found` と同じ

#### Scenario: adbe.x509.rsa_sha1 は範囲の中なら notChecked

- **WHEN** `SubFilter` が `adbe.x509.rsa_sha1` で、範囲がファイルの中に収まる `/ByteRange` を持つファイル（`sig-x509-rsa-sha1.pdf`）を数える
- **THEN** `found` は 1、`notChecked` は 1、`doesNotFit` は 0

### Requirement: SPEC-WRITER-COMMON-ERRORS-013 SIGNED_PDF は配置の数を書き、合う配列があるときだけ preserveSignatures を案内する

暗号化されていない入力で `found` が 0 の文書は、署名の無い文書として扱う（SHALL）。`found` が 1 以上の文書は、フラグが無ければ `SIGNED_PDF` で断り、`detail.byteRanges` に `found`・`fits`・`doesNotFit`・`notChecked` を書く（SHALL）。`doesNotFit` が `found` より少なく、呼ばれたツールが `preserveSignatures` を引数に持つなら、`next_actions` を `retry_with_preserveSignatures`、`retry_with_allowBreakingSignatures` の順にし（SHALL。`action` と `example` の値は変えない）、`preserveSignatures: true` の呼び出しを通して、`doesNotFit` か `notChecked` が 1 以上なら成功の応答の `warnings` にその件数を書く（SHALL）。

#### Scenario: 一部の配列が合わないファイルへの preserveSignatures は通して件数を書く

- **WHEN** 書き直したファイルに署名を 1 本足したファイルを、`preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に合わない配列の件数がある

#### Scenario: すべての配列が合うファイルは今までどおり

- **WHEN** `selfmade-pades-lta.pdf` を `preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`incremental` は `true` で、`warnings` に `/ByteRange` についての項目が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-014 allowBreakingSignatures の成功は、署名辞書が出力に残ることを書く

`allowBreakingSignatures: true` で書いた成功の応答の `warnings` には、ファイル全体を書き直したことと、署名辞書が出力に残っていることを書く（SHALL）。

#### Scenario: allowBreakingSignatures の成功は署名辞書が残ることを書く

- **WHEN** `selfmade-pades-lta.pdf` を `allowBreakingSignatures: true` 付きで `set_metadata` に渡す
- **THEN** 成功し、`warnings` に署名辞書が出力に残っている旨の項目がある

### Requirement: SPEC-WRITER-COMMON-ERRORS-015 応答と説明文は、署名が有効であることを言わない

pdf-writer-mcp の応答（`error`・`hint`・`next_actions[].reason`・`warnings`）、ツールの説明文、`instructions` は、署名が有効であること、署名者が真正であること、増分更新が合わなくなった配置を直すこと、を言わない（SHALL）。`preserveSignatures` について書くのは、増分更新で追記し既存のバイトを書き換えないこと（§12.8.1 NOTE 1）と、署名の検証は pdf-verify-mcp の `verify_signatures` が行うことまでとする（SHALL）。`invalidate` は、writer 自身がファイル全体を書き直すことについての文に限って使う（SHALL）。

#### Scenario: 署名についての文に有効性の語が無い

- **WHEN** `tools/list` の説明文と `instructions`、`SIGNED_PDF` の本文、`preserveSignatures: true` の成功の応答を読む
- **THEN** どれにも `valid`・`intact`・`authentic`・`keep the signatures`・`keeping the signatures` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-016 どの配列も合わない文書への preserveSignatures は断る

`doesNotFit` が `found` と同じ文書（`found` は 1 以上）では、`SIGNED_PDF` の `next_actions` を `retry_with_allowBreakingSignatures` だけにし、`preserveSignatures: true` の呼び出しも `SIGNED_PDF` で断って出力を作らない（SHALL）。`error` と `hint` には、どの配列もこのファイル上で配置が合わないことと、書き直される前のファイルが残っていればそちらを使うことを書く（SHALL）。

#### Scenario: どの配列も合わないファイルへの preserveSignatures は断る

- **WHEN** `selfmade-pades-lta.pdf` を `qpdf in.pdf out.pdf` で書き直したファイルを、`preserveSignatures: true` 付きで `set_metadata` に渡す
- **THEN** `code` は `SIGNED_PDF`、`detail.byteRanges.doesNotFit` は `detail.byteRanges.found` と同じで、出力ファイルは無く、`next_actions` に `retry_with_preserveSignatures` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-017 読んでいるあいだに入力が変わったら FILE_CHANGED で断る

SPEC-WRITER-INCREMENTAL-UPDATE-001 の読み方で入力を開いた編集は、開いたときの入力のファイルの大きさと更新時刻を覚え、出力に複製する前と複製した後に比べる（SHALL）。どちらかが変わっていたとき、または複製した長さが開いたときの長さと違うときは、`INVALID_ARGUMENT`（`retryable: true`）で断り、`detail` に `reason: "FILE_CHANGED"`・`path`（入力のパス）・`cause`（何が変わったか）を書き、出力を作らない（SHALL。一時ファイルは消す）。形は pdf-verify-mcp の SPEC-VERIFY-COMMON-ERRORS-007 と同じにする（SHALL）。

#### Scenario: 編集のあいだに入力が書き換えられた

- **WHEN** `preserveSignatures: true` の `set_metadata` が入力を開いた後、出力に複製する前に、入力のファイルの後ろにバイトを足す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FILE_CHANGED`、`detail.path` は入力のパスで、出力のファイルは無い

#### Scenario: 入力が変わらなければ断らない

- **WHEN** 同じ呼び出しを、入力を変えずに行う
- **THEN** 成功し、`FILE_CHANGED` にならない

### Requirement: SPEC-WRITER-COMMON-ERRORS-018 署名辞書は相互参照の間接オブジェクトから、verify と同じ規則で数える

暗号化されていない文書（trailer に `/Encrypt` が無い）では、相互参照（鎖が切れた文書では回復したもの）に載る間接オブジェクトのうち、`/ByteRange` と `/Contents` を両方持つ辞書を署名辞書とする（SHALL。pdf-verify-mcp 0.41.0 の `verify_signatures` と同じ規則）。ファイルの中のオブジェクトは先頭の辞書だけを読み、ストリームの中身を読まない（SHALL）。暗号化された文書では、入力を 65,536 バイト以下の塊で読みながら、バイト列に現れる `/ByteRange` を探す（SHALL）。どちらも `/ByteRange` を整数の組（開始位置・長さ）の配列として、同じ辞書の `/SubFilter` を名前として読み、配列として読めないものは数えない（SHALL）。読めた配列は `found` に数え、012 の判定で `fits`・`doesNotFit`・`notChecked` のどれか 1 つに入れる（SHALL）。

#### Scenario: 配列として読めない /ByteRange の文字列は数えない

- **WHEN** 内容ストリームの文字列に `/ByteRange` という語だけを持ち、署名辞書を持たないファイルを数える
- **THEN** `found` は 0

#### Scenario: 署名フィールドの V にある署名辞書を数える

- **WHEN** `/AcroForm` の `/Fields` の署名フィールド（`FT` は `Sig`）の `V` に、このファイルの上で合う `/ByteRange` を持つ署名辞書がある文書を数える
- **THEN** `found` は 1、`fits` は 1

#### Scenario: 親から継承した FT も署名フィールドとして辿る

- **WHEN** `FT` が `Sig` の親フィールドの `/Kids` にある、`FT` を持たない終端のフィールドの `V` に署名辞書がある文書を数える
- **THEN** `found` は 1

#### Scenario: どのフィールドからも辿れない署名辞書も数える

- **WHEN** 署名フィールドの `V` にある署名辞書 1 つに加えて、増分更新で足した、どのフィールドからも参照されない署名辞書（`/Type /Sig` と配列として読める `/ByteRange` と `/Contents` を持つ）を 1 つ持つ文書を数える
- **THEN** `found` は 2（0.39.0 では 1、0.38.0 では 2）

#### Scenario: /AcroForm の無い文書のページ上の署名フィールドを数える

- **WHEN** catalog に `/AcroForm` が無く、ページの `/Annots` にある署名フィールド（`FT` は `Sig`）の `V` に署名辞書がある文書を数える
- **THEN** `found` は 1（0.39.0 では 0）

#### Scenario: コメントの中の /ByteRange は数えない

- **WHEN** 署名辞書を持たず、`%%EOF` の後ろに `% /ByteRange [0 0 0 0]` というコメントの行を持つ文書を、フラグ無しで `set_metadata` に渡す
- **THEN** `SIGNED_PDF` にならずに成功する（0.38.0 では `SIGNED_PDF`）

#### Scenario: 鎖が切れた文書では、前の版の署名辞書も数える

- **WHEN** 2 つの版で署名フィールドと署名辞書を 1 つずつ足し、最後の trailer の `/Prev` を 0 にした文書を `preserveSignatures: true` で開く
- **THEN** `found` は 2

#### Scenario: 暗号化された文書はフィールドを辿らずに数える

- **WHEN** 空の利用者パスワードで暗号化され、どのフィールドからも参照されない署名辞書を 1 つ持つ文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.byteRanges.found` は 1

### Requirement: SPEC-WRITER-COMMON-ERRORS-019 基準を超える入力は allowLargeFile で 1 回ごとに承諾して編集する

入力の PDF を開く編集のツールは、引数 `allowLargeFile`（真偽値、既定 `false`）を受け取る（SHALL）。SPEC-WRITER-COMMON-ERRORS-009（`merge_pdfs` では 010 の合計）の基準を超える入力を、`allowLargeFile: true` の呼び出しに限り、SPEC-WRITER-COMMON-ERRORS-021 の天井まで編集する（SHALL）。そのときの応答は、最上位に `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を置き、基準を超える入力を承諾のうえで編集したことを応答の文に書く（SHALL）。基準を超えずに編集したときは `largeFile` を置かない（SHALL）。承諾はその 1 回の呼び出しだけに当て、サーバーは覚えない（SHALL）。

#### Scenario: allowLargeFile を付けると基準を超える入力を編集する

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `rotate_pages` に渡す
- **THEN** 成功し、`largeFile` は `{ "sizeBytes": 入力のバイト数, "limitBytes": 1048576, "ceilingBytes": 1073741824, "consent": "argument" }`、出力は基準を上げて同じ引数で書いた出力と同じ

#### Scenario: merge_pdfs は合計に当てる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、0.6 MiB の PDF を 2 つ `allowLargeFile: true` で `merge_pdfs` に渡す
- **THEN** 成功し、`largeFile.sizeBytes` は 2 つの大きさの合計

#### Scenario: 承諾は次の呼び出しに持ち越さない

- **WHEN** `allowLargeFile: true` で編集した後に、同じ PDF を `allowLargeFile` 無しで同じツールに渡す
- **THEN** `code` は `FILE_TOO_LARGE`、出力のファイルは無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-020 allowLargeFile が無いときの FILE_TOO_LARGE は、呼び直す手を先に案内する

基準を超える入力を `allowLargeFile` 無しで渡されたときの `FILE_TOO_LARGE` は、`next_actions` を `allow_large_file`（同じツールを `allowLargeFile: true` で呼び直す手。`example.arguments` は `{ "allowLargeFile": true }`）、`raise_size_limit` の順にし、`detail` に `ceilingBytes` を足す（SHALL）。

#### Scenario: 呼び直す手を先に案内する

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile` 無しで `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`next_actions` の `action` は順に `allow_large_file`・`raise_size_limit`、`detail.ceilingBytes` は 1073741824、出力のファイルは無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-021 天井は環境変数で決め、allowLargeFile でも超えない

天井は、環境変数 `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`（単位は MiB）の値にし、設定が無いとき・正の数でない値のときは 1,024 MiB（1,073,741,824 バイト）にする（SHALL）。値が基準より小さいときは、基準を天井とする（SHALL）。天井を超える入力（`merge_pdfs` では合計）は、`allowLargeFile: true` でも、中身を読む前に `FILE_TOO_LARGE` で断り、出力を作らない（SHALL）。このときの `detail` は、009 の項目に `reason: "OVER_CEILING"`・`ceilingBytes`・`ceilingEnvVar` を足し、`next_actions` は `raise_size_ceiling`（`example.env` に、この入力が通る天井の値）だけにする（SHALL）。

#### Scenario: 天井を超える入力は allowLargeFile でも断る

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `1`、`PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `rotate_pages` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は `OVER_CEILING`、`detail.ceilingBytes` は 1048576、`detail.ceilingEnvVar` は `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB`、`next_actions` は `raise_size_ceiling` の 1 つだけ、出力のファイルは無い

#### Scenario: 設定が無いときの天井は 1 GiB

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を設定しない
- **THEN** 天井は 1073741824 バイト

#### Scenario: 基準より小さい天井は基準にそろえる

- **WHEN** `PDF_WRITER_MAX_FILE_SIZE_MB` を `300`、`PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` を `100` にする
- **THEN** 天井は 314572800 バイト

### Requirement: SPEC-WRITER-COMMON-ERRORS-022 暗号化を署名より先に確かめ、増分で書けない編集は ENCRYPTED_PDF で断る

既存の PDF を編集するツールは、trailer の `/Encrypt`（ISO 32000-2 §7.5.5 Table 15）を、署名の確認より先に確かめる（SHALL）。暗号化された文書は、SPEC-WRITER-INCREMENTAL-UPDATE-006 の条件で増分更新として書けるときだけ編集し、それ以外は `allowBreakingSignatures` の有無にかかわらず `ENCRYPTED_PDF` で断る（SHALL）。`next_actions` に `retry_with_preserveSignatures` を書くのは、`preserveSignatures: true` を付けて呼び直せば 006 と 024 の条件を満たすときだけにする（SHALL）。

#### Scenario: 増分で書ける暗号化文書に preserveSignatures が無ければ、呼び直しを案内する

- **WHEN** `V` 5・`R` 6・`AESV3`・`P` -4 で、空の利用者パスワードで暗号化された文書を、`preserveSignatures` を付けずに `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`next_actions[0].action` は `retry_with_preserveSignatures`

#### Scenario: 増分で書けないツールは、呼び直しを案内しない

- **WHEN** 同じ文書を `rotate_pages` と `merge_pdfs` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`next_actions` に `retry_with_preserveSignatures` が無い

#### Scenario: allowBreakingSignatures では通らない

- **WHEN** 同じ文書を、`allowBreakingSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`

#### Scenario: 暗号化されていない署名付き文書は今までどおり SIGNED_PDF

- **WHEN** `/ByteRange` を含む暗号化されていない文書を `set_metadata` に渡す
- **THEN** `code` は `SIGNED_PDF` で、`next_actions[0].action` は `retry_with_preserveSignatures`

### Requirement: SPEC-WRITER-COMMON-ERRORS-023 ENCRYPTED_PDF は、増分で書けるかと、書けない理由を detail.encryption に書く

`ENCRYPTED_PDF` の `detail.encryption` に、`keyDerived`（空の利用者パスワードで鍵を導けたか）と `appendable`（増分で書ける文書か）を真偽値で書く（SHALL）。鍵を導けたときは `v`・`r`・`p`（暗号化辞書の値）も書く（SHALL）。`appendable` が `false` のときは `reason` に `KEY_NOT_DERIVED`・`UNSUPPORTED_ENCRYPTION`・`PERMS_MISMATCH`・`BROKEN_CHAIN` のどれかを書く（SHALL）。署名辞書を持つ文書では、今までどおり `detail.byteRanges` を書き、`hint` に復号のコマンドの例を書かない（SHALL）。

#### Scenario: 鍵を導けない文書

- **WHEN** 利用者パスワード付きで暗号化された文書を `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption.keyDerived` は `false`、`appendable` は `false`、`reason` は `KEY_NOT_DERIVED` で、`hint` に `password` がある

#### Scenario: V 4・AESV2 の文書は増分で書けない

- **WHEN** `V` 4・`R` 4・`AESV2` で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption` の `v` は 4、`appendable` は `false`、`reason` は `UNSUPPORTED_ENCRYPTION`

#### Scenario: Perms と P が合わない文書は断る

- **WHEN** `V` 5・`R` 6 で、`Perms` を復号した値と `P` が合わない文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.encryption.reason` は `PERMS_MISMATCH`

#### Scenario: 署名辞書を持つ暗号化文書は、復号の例を出さない

- **WHEN** `P` -4 で暗号化され、配列として読める `/ByteRange` を 1 つ持つ文書を、`preserveSignatures` を付けずに `set_metadata` に渡す
- **THEN** `detail.byteRanges.found` は 1、`detail.encryption.appendable` は `true` で、`hint` に `qpdf` と `--decrypt` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-024 P が許さない操作は ENCRYPTION_PERMISSION_DENIED で断る

暗号化文書への増分更新は、暗号化辞書の `P`（ISO 32000-2 §7.6.4.2 Table 22）で、ツールが要るビットがすべて 1 のときだけ書く（SHALL）。要るビットは、`add_bookmarks` が 11、`add_annotation` が 6（タグ付きの文書では 6 と 4）、`tag_form_fields` が 6 と 4、`set_metadata`・`attach_file`・`ensure_tagged`・`stamp_page_numbers`・`add_watermark` が 4 とする（SHALL）。足りないときは `ENCRYPTION_PERMISSION_DENIED`（`retryable: false`）で断り、`detail` に `p`・`requiredBits`・`missingBits` を書き、出力を書かない（SHALL）。この検査は DocMDP の検査（§12.8.2.2）より先に行い、両方を通った編集だけを書く（SHALL）。

#### Scenario: 内容の変更を許さない文書への set_metadata を断る

- **WHEN** `P` -1324（ビット 4・6・9・11 が 0）で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `code` は `ENCRYPTION_PERMISSION_DENIED`、`retryable` は `false`、`detail.p` は -1324、`detail.requiredBits` は `[4]`、`detail.missingBits` は `[4]` で、出力のファイルは無い

#### Scenario: 組み立てだけを許す文書には、しおりだけを足せる

- **WHEN** `P` -300（ビット 11 だけが 1）で暗号化された文書を、`preserveSignatures: true` を付けて `add_bookmarks` と `set_metadata` に渡す
- **THEN** `add_bookmarks` は成功し、`set_metadata` は `ENCRYPTION_PERMISSION_DENIED` になる

#### Scenario: 注釈を許す文書でも、タグ付きなら内容の変更の許可が要る

- **WHEN** `P` -1036（ビット 6 と 9 が 1、ビット 4 が 0）で暗号化された、タグの無い文書とタグ付きの文書を、`preserveSignatures: true` を付けて `add_annotation` に渡す
- **THEN** タグの無い文書は成功し、タグ付きの文書は `ENCRYPTION_PERMISSION_DENIED` で `detail.missingBits` は `[4]` になる

### Requirement: SPEC-WRITER-COMMON-ERRORS-025 ENCRYPTION_PERMISSION_DENIED は、許可を回避する手を案内しない

`ENCRYPTION_PERMISSION_DENIED` の `hint` と `next_actions` に、文書を復号するコマンドの例と、`allowBreakingSignatures` での呼び直しを書かない（SHALL）。`hint` には、文書の `P` がその操作を許していないこと、pdf-writer-mcp は利用者アクセス（空の利用者パスワード）で開くこと、読むだけなら pdf-reader-mcp と pdf-verify-mcp がそのまま読めることを書く（SHALL）。

#### Scenario: hint に復号の例が無い

- **WHEN** `P` -1324 で暗号化された文書を、`preserveSignatures: true` を付けて `set_metadata` に渡す
- **THEN** `hint` に `qpdf` と `--decrypt` が無く、`pdf-reader-mcp` があり、`next_actions` に `retry_with_allowBreakingSignatures` が無い

### Requirement: SPEC-WRITER-COMMON-ERRORS-026 preserveSignatures を引数に持たないツールは、その呼び直しを案内しない

`tools/list` の `inputSchema` に `preserveSignatures` が無いツールが返す `SIGNED_PDF` は、`next_actions` に `retry_with_preserveSignatures` を書かず、`retry_with_allowBreakingSignatures` だけを書く（SHALL）。`hint` には、このツールがファイル全体を書き直すことと、`preserveSignatures: true` で増分更新として書けるツールの名前を書く（SHALL）。`preserveSignatures` を引数に持つツールの `SIGNED_PDF` は、013 と 016 のとおりにする（SHALL）。

#### Scenario: rotate_pages の SIGNED_PDF に preserveSignatures の呼び直しが無い

- **WHEN** 署名辞書を 1 つ持つ、配置の合う文書を、フラグなしで `rotate_pages` に渡す
- **THEN** `code` は `SIGNED_PDF`、`next_actions` の `action` は `retry_with_allowBreakingSignatures` の 1 つだけで、`hint` に `set_metadata` と `preserveSignatures` がある

#### Scenario: 案内に書く引数は、そのツールの inputSchema にある

- **WHEN** 既存の PDF を編集する各ツールに、同じ署名つきの文書をフラグなしで渡す
- **THEN** どのツールでも、`next_actions[].example` のキーは、そのツールの `tools/list` の `inputSchema.properties` にある

#### Scenario: set_metadata の SIGNED_PDF は今までどおり

- **WHEN** 同じ文書を、フラグなしで `set_metadata` に渡す
- **THEN** `next_actions[0].action` は `retry_with_preserveSignatures`、`next_actions[1].action` は `retry_with_allowBreakingSignatures`

### Requirement: SPEC-WRITER-COMMON-ERRORS-027 P が変更を許さない暗号化文書に、復号の例を書かない

鍵を導けた暗号化文書の `ENCRYPTED_PDF` は、暗号化辞書の `P` のビット 4（ISO 32000-2 §7.6.4.2 Table 22）が 0 のとき、`hint` に文書を復号するコマンドの例を書かない（SHALL）。そのときの `hint` には、文書の `P` が変更を許していないことと、読むだけなら pdf-reader-mcp と pdf-verify-mcp がそのまま読めることを書く（SHALL）。ビット 4 が 1 で署名辞書の無い文書への `hint` は、今までどおり復号の例を書く（SHALL）。

#### Scenario: ビット 4 が 0 の文書に rotate_pages を呼ぶ

- **WHEN** `V` 5・`R` 6 で利用者パスワードが空、`P` が -1324 の署名の無い文書を、`rotate_pages` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`hint` に `qpdf` と `--decrypt` が無く、`pdf-reader-mcp` がある

#### Scenario: ビット 4 が 1 の文書は今までどおり

- **WHEN** `V` 5・`R` 6 で利用者パスワードが空、`P` が -4 の署名の無い文書を、`rotate_pages` に渡す
- **THEN** `code` は `ENCRYPTED_PDF` で、`hint` に `qpdf --decrypt` がある
