# Record

- 版: 0.35.1（案）。`package.json` の版は、リリースの手順（`npm version patch`）で上げる
- 作業: 2026-12-12（Claude、claude.ai、モデル claude-opus-5-5）
- 人が判断した箇所: 直すこと自体（公開版の動作確認の報告の 1・2）

## 測ったこと

- `src/` を変える前: 足した 5 件のうち 4 件が落ちる（「ほかの宣言に無いキー」は前から通る）
- 公開版 0.35.0 を npx 相当で起動して確かめた症状: `outputPath` → `Input validation error: … Unrecognized key: "outputPath"`、入力の置き場所の外を指すリンク `link.pdf` → `DOC_NOT_FOUND`

## 仕様と実装のずれ

- 0 件

## 気づいたこと

- MCP SDK は `tools/call` の入力を Zod で先に検査し、`Input validation error: …` で返す。ハンドラまで届かないので、誤り文は Zod のスキーマの `error` で作った（`tools/list` の JSON Schema は変わらない）
