# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 0.33.1 の `validation.ts` の `zPath` と、パスを読み書きする箇所を読む
- [x] 1.2 0.33.1 で、`attach_file` に外のファイルを渡す・`outputPath` に既存のファイルを渡す、の 2 つを一時ディレクトリで測り、proposal.md の「ソースで確かめたこと」を実測で置き換える
- [x] 1.3 proposal.md と差分の `specs/allowed-dirs/spec.md`（ADDED 001〜004）
- [x] 1.4 人の承認（「人が判断すること」8 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 変更の前のテストの件数を、`TEST_FONT_PATH` あり・なしで測って記録する
- [x] 2.2 `tests/allowed-dirs.test.ts` を書く。describe / it の名前に仕様 ID と Scenario 名を書く
- [x] 2.3 実装の前に落ちるテストと通るテストを記録する（001〜003 の断る Scenario は落ち、「今までどおり」の Scenario は通る見込み）

## 3. 実装

- [x] 3.1 環境変数を読み、項目を実際のパスに解く（`src/utils/allowed-dirs.ts` にまとめた）
- [x] 3.2 パスが一覧の中にあるかを確かめる関数（読む用・書く用）。`src/errors.ts` に `OUTSIDE_ALLOWED_DIRS`
- [x] 3.3 20 ツールのハンドラの入口で、パスの引数をすべて確かめてから処理に入る（`inputPaths` の各要素、`split_pdf` の `outputDir` を含む）。確かめる箇所を 1 つにまとめ、引数を足したときに漏れない形にする
- [x] 3.4 設定しないときの、起動時の標準エラーの告知と、`instructions` の先頭の告知（005）
- [x] 3.5 実装を 1 か所ずつ逆にして、対応するテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 パスの引数を持つツールを `tools/list` の `inputSchema` から数え上げ、3.3 が全部を通っていることを突き合わせる（`zPath` を使う引数の一覧と同じ数）
- [ ] 4.2 報告の再現キットの `poc.py`（環境変数あり・なし）を手元で走らせる。CI には入れない
- [x] 4.3 `npm test`（`TEST_FONT_PATH` あり・なし。なしでも通る）、typecheck、lint
- [x] 4.4 README（英語・日本語）の「読み書きできる場所」の節、`SECURITY.md`、CHANGELOG（0.34.0 案）、`docs/DESIGN.md` の版の行
- [x] 4.5 record.md
- [ ] 4.6 `openspec archive` の後、正本 `openspec/specs/allowed-dirs/spec.md` に front matter（`spec_id`・`kind`・`introduced_by`）と Purpose を書き足し、`npx openspec validate --all && npx spec-ids check` が通る
