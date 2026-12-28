## ADDED Requirements

### Requirement: SPEC-WRITER-OUTPUT-VERSION-011 /ModDate を書く編集は xmp:ModifyDate を同じ時刻にする

編集ツールは、Info の `/ModDate` を書くとき、文書の XMP に `xmp:ModifyDate` があれば、その値を `/ModDate` と同じ時刻に書き換える（SHALL。ISO 32000-2 R-14.3.4-5）。`xmp:MetadataDate` があれば、それも同じ時刻にする（SHALL）。全体の書き直しでも、`preserveSignatures: true` の増分更新でも同じにする（SHALL）。XMP のほかの値は変えない（SHALL）。XMP の無い文書に `/Metadata` を作らず、`xmp:ModifyDate` の無い XMP にその項目を足さない（SHALL）。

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

- **WHEN** XMP に `xmp:ModifyDate` の無い文書に `add_bookmarks` を呼ぶ
- **THEN** 出力の XMP に `xmp:ModifyDate` は無い

### Requirement: SPEC-WRITER-OUTPUT-VERSION-012 XMP の日時を合わせられないときは警告する

編集ツールは、文書に `/Metadata` があるのに XMP を読めず（ストリームでない、復号できない、UTF-8 の文字として読めない）、`xmp:ModifyDate` を合わせられなかったとき、XMP を書き換えずに編集の結果を書き、応答の `warnings` に、XMP を変えなかったことと、`/ModDate` と食い違う場合があることを書く（SHALL）。

#### Scenario: 復号できない XMP を持つ文書

- **WHEN** `/Metadata` のストリームが `/Filter /FlateDecode` を名乗り、中身が Flate として読めない文書に `add_bookmarks` を呼ぶ
- **THEN** しおりは書かれ、`warnings` に XMP を変えなかったことを伝える文がある
