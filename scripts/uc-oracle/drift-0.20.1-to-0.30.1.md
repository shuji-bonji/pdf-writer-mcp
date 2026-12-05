# lock（0.20.1）と 0.30.1 のずれの帰属（2026-12-06・#40）

`uc-oracle.lock.json` は 0.20.1（2026-08-18、qpdf 12.4.0・veraPDF 1.30.0・`--verify` 付き）で採ってある。0.30.1 で回すと、lock との差が 47 検体あった。この文書は、その差を「環境の違い」と「どの版の変更か」に分けたものである。lock を採り直す前に読む。

## 採り方

- 同じ環境（Linux x64・Node 22.23.5・qpdf 11.9.0・verify サーバ無し）で、v0.20.1 から v0.30.1 までの 20 版のそれぞれの `dist` に、同じオラクル（`scripts/uc-oracle/` は v0.20.1 から変わっていない）を回した
- 測るためのファイル（NotoSansJP・LiberationSans・`form-basic.pdf`・pdf-agent-stack の検体 2 つ・pdf20examples）をすべて置き、20 版とも 29 検体を測った（測れず 0・失敗 0）
- lock との差の各行（面・検体・位置）について、それが最初に現れた版を求めた。途中で現れて消えた行は 0 行

## 結果

| 最初に現れた版 | 行 | 中身 | 帰属 |
| --- | ---: | --- | --- |
| v0.20.1（lock と同じ版） | 13 | 判定面が測れない（verify サーバが無い）7 行・`input-signed-preserve` の署名面が `undecided` 5 行・`input-signed-5sigs` の構造が読める（qpdf 11 は読み、lock を採った qpdf 12 は読めない）1 行 | 環境 |
| v0.21.1 | 2 | `ensure_tagged` の応答に「CLAIMS PDF/UA-1 … NOT checked」の警告 | 0.21.1 Fixed（`ensure_tagged` が常に警告を返す） |
| v0.24.0 | 14 | `ensure_pdfa` の `wasDeclared` → `previousDeclaration`、`ensure_tagged` の `requirementsChanged`・`replacedRequirements` | 0.24.0 Changed（#11、F-31）ほか |
| v0.25.0 | 40 | Markdown のリストが `Lbl`・`LBody`・`ListNumbering` を持つ（構造木・内容・オブジェクトの数）。字下げの変化 | 0.25.0 Fixed（#12） |
| v0.27.0 | 6 | PDF 2.0 の出力の XMP に `dc:title` が残る | 0.27.0 Fixed（PDF 2.0 を編集しても `dc:title` を落とさない） |
| v0.28.0 | 44 | 全ツールの応答に `output: { pdfVersion, declares }`（38 行）、XMP の作り直しの形と警告の文、`input-incremental-save` の Info の `Title` が XMP へ移る | 0.28.0 Added（`output`・#28）・Changed（PDF 2.0 の `set_metadata`、XMP の作り直し） |
| 帰属できない差 | **0** | | |

行の数は、差の 1 件ごとに「面・検体・位置」を 1 行と数えた（オラクルの表示の「111 行」と数え方が少し違う）。0.30.0（#34）と 0.31.0（#38）は、lock との差を 1 行も変えなかった（29 検体に、ページを写すツールで名前付きの行き先を落とす形の検体が無い）。

## lock を採り直すとき

- veraPDF と verify サーバのある手元の Mac で `npm run oracle:update` を回す（`--verify` 込み）。クラウドには veraPDF が無く、判定面が `undecided` になる
- 実装の変更と同じコミットに入れない（README の規律）
- 採り直した後の qpdf の版を確かめる。qpdf 12 は `dss-pades-5sigs-doctimestamp.pdf` の構造を読めない（入力の時点でページツリーの節点に `/Type /Page` が無い）。手元の Mac の `unable to find page tree` はこれで、lock の `structureUnreadable: 1` と同じもの
