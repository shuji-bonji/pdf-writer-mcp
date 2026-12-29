## ADDED Requirements

### Requirement: SPEC-WRITER-OUTPUT-VERSION-011 /ModDate を書く編集は xmp:ModifyDate を同じ時刻にする

編集ツールは、Info の `/ModDate` を書くとき、文書に XMP があれば、`xmp:ModifyDate` を `/ModDate` と同じ時刻にする（SHALL。ISO 32000-2 R-14.3.4-5）。`xmp:ModifyDate` が無い XMP には、その項目を足す（SHALL）。`xmp:MetadataDate` は、既にあるときだけ同じ時刻にし、無いときは足さない（SHALL）。全体の書き直しでも、`preserveSignatures: true` の増分更新でも同じにする（SHALL）。XMP のほかの値は変えない（SHALL）。XMP の無い文書に `/Metadata` を作らない（SHALL）。

#### Scenario: XMP を持つ文書にしおりを足す

- **WHEN** `tagged: true` で作った文書に、時刻を進めてから `add_bookmarks` を呼ぶ
- **THEN** 出力の Info の `/ModDate` と XMP の `xmp:ModifyDate` は同じ時刻で、入力の時刻より後である

#### Scenario: 増分更新でページ番号を押す

- **WHEN** 同じ文書に、時刻を進めてから `stamp_page_numbers` を `preserveSignatures: true` で呼ぶ
- **THEN** 出力を開き直して読んだ `/ModDate` と `xmp:ModifyDate` は同じ時刻で、入力の長さまでのバイトは入力と同じである

#### Scenario: 認証署名つきの文書に注釈を足す

- **WHEN** DocMDP の `P` が 3 の、XMP に `xmp:ModifyDate` を持つ文書に、時刻を進めてから `add_annotation` を `preserveSignatures: true` で呼ぶ
- **THEN** 出力を開き直して読んだ `/ModDate` と `xmp:ModifyDate` は同じ時刻で、入力の長さまでのバイトは入力と同じである

#### Scenario: 日時のほかの値は変わらない

- **WHEN** XMP に `dc:title` と writer の知らない名前空間の項目を持つ文書に `add_watermark` を呼ぶ
- **THEN** 出力の XMP は、`xmp:ModifyDate` と `xmp:MetadataDate` の値のほかは入力と同じである

#### Scenario: XMP の無い文書

- **WHEN** `/Metadata` の無い文書に `add_bookmarks` を呼ぶ
- **THEN** 出力の catalog に `/Metadata` は無く、`/ModDate` は書かれている

#### Scenario: xmp:ModifyDate の無い XMP

- **WHEN** XMP に `xmp:ModifyDate` も `xmp:MetadataDate` も無い文書に `add_bookmarks` を呼ぶ
- **THEN** 出力の XMP の `xmp:ModifyDate` は `/ModDate` と同じ時刻で、`xmp:MetadataDate` は無く、入力の XMP にあった項目はそのまま残っている

### Requirement: SPEC-WRITER-OUTPUT-VERSION-012 XMP の日時を合わせられないときは警告する

編集ツールは、文書に `/Metadata` があるのに XMP を読めず（ストリームでない、復号できない、UTF-8 の文字として読めない）、`xmp:ModifyDate` を合わせられなかったとき、XMP を書き換えずに編集の結果を書き、応答の `warnings` に、XMP を変えなかったことと、`/ModDate` と食い違う場合があることを書く（SHALL）。

#### Scenario: 復号できない XMP を持つ文書

- **WHEN** `/Metadata` のストリームが `/Filter /FlateDecode` を名乗り、中身が Flate として読めない文書に `add_bookmarks` を呼ぶ
- **THEN** しおりは書かれ、`warnings` に XMP を変えなかったことを伝える文がある

### Requirement: SPEC-WRITER-OUTPUT-VERSION-013 PDF/A-4 の文書の編集は Info 辞書を作らない

編集ツールは、入力が PDF/A-4 を宣言していて（XMP の `pdfaid:part` が 4）、catalog に `/PieceInfo` が無く、トレーラに `/Info` が無いとき、Info 辞書を作らない（SHALL。veraPDF の PDF/A-4 の規則 `6.1.3-4`）。更新日時は XMP の `xmp:ModifyDate` に書く（SHALL）。

#### Scenario: PDF/A-4 の文書にしおりを足す

- **WHEN** `ensure_pdfa` の `pdfa-4` の出力に、時刻を進めてから `add_bookmarks` を呼ぶ
- **THEN** 出力のトレーラに `/Info` は無く、XMP の `xmp:ModifyDate` は入力の時刻より後である

#### Scenario: PDF/A-3b の文書にしおりを足す

- **WHEN** `ensure_pdfa` の `pdfa-3b` の出力に `add_bookmarks` を呼ぶ
- **THEN** 出力の `/ModDate` と `xmp:ModifyDate` は同じ時刻である
