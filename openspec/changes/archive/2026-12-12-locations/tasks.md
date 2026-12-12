# Tasks

## 0. 前提

- [x] 0.1 方針は人が決めている（2026-12-12、第 2 版。s1000d-stack にそろえ、`allowedDirs` をやめて入力の置き場所 `PDF_INPUT_DIRS`・`inputDirs` と出力先 `PDF_OUTPUT_DIR`・`outputDir` に分ける。`outputPath` → `outputFile`、`split_pdf` の `outputDir` → `outputFolder`、既存は `overwrite: true` のときだけ。読むパスは相対パスも可、複数一致は候補を示して断る。`allowedDirs` は読み替えず警告。0.34.0 は公開後に人が deprecate）。ブランチは `fix/locations`

## 1. 受入テスト

- [x] 1.1 `tests/locations.test.ts` を足す（`tests/allowed-dirs.test.ts` は消す）。名前を「SPEC-WRITER-LOCATIONS-<3 桁> <Scenario 名>」で始める
- [x] 1.2 検査を外した `src/` で落ちることを確かめる（絶対パスの場所の判定を外すと 4 件、既存のファイルの確認を外すと 2 件、`outputFolder` の解決を外すと 1 件が落ちた）

## 2. 実装

- [x] 2.1 `src/services/locations.ts`（reader・verify と同じファイル）を足し、`src/utils/allowed-dirs.ts` を消す
- [x] 2.2 `src/tools/public-args.ts`（`toPublicSchema`・`toInternalArgs`）を足し、`definitions.ts` の inputSchema と `handlers.ts` の `guarded` から使う。set_metadata のオブジェクト横断の規則は `withSetMetadataRules` にして、公開の形にも当てる
- [x] 2.3 `split_pdf` の `prefix` にフォルダーの区切りを使えなくする（内部のスキーマ）
- [x] 2.4 `errors.ts` の `toStructuredError` で場所の誤りを family の形にする。`server.ts` の `instructions` と `index.ts` の起動時の文を直す
- [x] 2.5 テストの準備（`tests/helpers/locations-setup.ts`）で一時ディレクトリ・リポジトリ・テスト用フォントの場所を入力の置き場所に、一時ディレクトリを出力先にする。MCP 越しに呼ぶ 4 ファイルは `tests/helpers/public-args.ts` の `asPublic` で `outputPath` を `outputFile` に直す。`registry.test.ts` の `split_pdf` の必須を `outputFolder` にする
- [x] 2.6 README（英語・日本語）、`SECURITY.md`、`docs/DESIGN.md`、CHANGELOG

## 3. 確認

- [x] 3.1 `TEST_FONT_PATH` なし・ありの両方で test、typecheck、check、build、`openspec validate --all` が終了コード 0
- [x] 3.2 `spec-ids check` は、archive の前は `SPEC-WRITER-ALLOWED-DIRS-001`〜`005`（正本にあってテストに無い）で落ちる。archive は人が次の順で行う（クローンの写しで確かめた。OpenSpec 1.14.1 は、要求が 0 件になる capability を archive で消せず、正本の front matter があると止まる）:
  1. proposal.md に `approved` と `pr` を書く
  2. `git rm openspec/specs/allowed-dirs/spec.md` と `git rm -r openspec/changes/locations/specs/allowed-dirs`（消す理由と移行は、この差分と proposal.md に残っている）
  3. `npx openspec archive locations --yes`
  4. 正本 `openspec/specs/locations/spec.md` の先頭に、差分と同じ front matter（`spec_id: WRITER`・`kind: common`・`introduced_by: locations`）を書き足す
  5. `npx openspec validate --all` と `npx spec-ids check` が通る
- [ ] 3.3 `npm version minor`（0.35.0）、署名、push、タグ、公開は人が行う。公開の後、人が 0.34.0 を `npm deprecate` で 0.35.0 へ案内する
