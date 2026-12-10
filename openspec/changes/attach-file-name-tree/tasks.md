# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 0.32.0 の `attach_file` を、根が `/Kids` の形の検体で測る
- [x] 1.2 normativepdf 0.12.0 の公開版を別のフォルダーに入れて、`compareNameTreeKeysAsText` と `options.compareKeys` が働くことを確かめる
- [x] 1.3 proposal.md と差分の `specs/attach-file/spec.md`（ADDED 001〜004）
- [x] 1.4 人の承認（「人が判断すること」8 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 変更の前のテストの件数を、`TEST_FONT_PATH` あり・なしで測って記録する
- [x] 2.2 `tests/attach-file-name-tree.test.ts` を書く。describe / it の名前に仕様 ID と Scenario 名を書く
- [x] 2.3 実装の前に落ちるテストと通るテストを記録する

## 3. 実装

- [x] 3.1 `package.json` の normativepdf を 0.12.0 に上げる
- [x] 3.2 木を読む・断る・1 項目足す（新しいファイルは作らず、`attachment-cos.ts` の中に書いた）。`src/errors.ts` に `NAME_TREE`
- [x] 3.3 `attachment-cos.ts` の `listEmbeddedFiles`・`attachFile` を乗り換える。`embeddedFileNames` と並べ直しを消す
- [x] 3.4 実装を 1 か所ずつ逆にして、対応するテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 0.32.0 の dist とこの変更の dist の A/B（ASCII の名前で出力のバイト列が同じ。違う所は 1 件ずつ理由を書く）
- [x] 4.2 pikepdf・`qpdf --check`（`/Kids` の形、符号化の混ざった木）
- [x] 4.3 コーパスの `/EmbeddedFiles` の根の形を数える。`/Kids` の形の文書に添付できるものには添付して、読み戻す
- [x] 4.4 `npm test`（`TEST_FONT_PATH` あり・なし）、typecheck、lint
- [x] 4.5 CHANGELOG（0.33.0 案。症状・原因・なぜ検知できなかったか）、`docs/DESIGN.md` の版の行、README の両方に書くことがあるかを確かめる
- [x] 4.6 record.md
- [ ] 4.7 `openspec archive` の後、正本 `openspec/specs/attach-file/spec.md` に front matter と Purpose を書き、`npx openspec validate --all && npx spec-ids check` が通る
