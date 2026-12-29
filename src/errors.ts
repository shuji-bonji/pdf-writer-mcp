/**
 * family-compatible 構造化エラー応答（E-2） — pdf-writer-mcp 実装
 *
 * 設計指針:
 * - pdf-reader-mcp v0.6.0 の error contract に準拠（`code` 文字列を共有）
 * - 共通パッケージ依存を持たない独立実装
 * - writer 固有のコード（SIGNED_PDF / TAGGED_PDF / FONT_REQUIRED /
 *   MISSING_GLYPH）を追加。いずれも「明示フラグや引数の追加で再試行できる」
 *   ガード系で、`retryable: true` + `next_actions` により出力パイプライン
 *   Skill / LLM エージェントが自律的に分岐できる。
 *
 * family contract 仕様:
 * @see https://github.com/shuji-bonji/houki-research-skill/blob/main/docs/ERROR-CODES.md
 */

/** family 共通コードの部分集合 + writer 固有拡張 */
import { LocationError, type LocationReason } from './services/locations.js';
export type WriterErrorCode =
  // 引数・入力（クライアント責任）
  | 'INVALID_ARGUMENT'
  // リソース未発見
  | 'DOC_NOT_FOUND'
  | 'FONT_NOT_FOUND'
  // PDF コンテンツ
  | 'INVALID_PDF'
  | 'ENCRYPTED_PDF'
  | 'ENCRYPTION_PERMISSION_DENIED'
  | 'UNSUPPORTED_PDF_FEATURE'
  | 'FILE_TOO_LARGE'
  // writer 固有ガード（フラグ・引数の追加で再試行可能）
  | 'SIGNED_PDF'
  | 'TAGGED_PDF'
  | 'FONT_REQUIRED'
  | 'MISSING_GLYPH'
  // システム
  | 'INTERNAL_ERROR';

/** 次に取るべきアクションの提案。LLM が読んで自律的に再試行することを想定 */
export interface NextAction {
  /** 推奨アクション（tool 名 or 自然言語） */
  action: string;
  /** どんなときに有効か */
  reason: string;
  /** 具体的な引数例（任意） */
  example?: Record<string, unknown>;
}

/** family-compatible 共通エラー応答 */
export interface WriterServiceError {
  /** 1文の人間可読メッセージ（LLM もここを読む） */
  error: string;
  /** プログラム判定用の安定したコード */
  code: WriterErrorCode;
  /** 追加情報（任意） */
  hint?: string;
  /** LLM が次に取るべき手段の候補 */
  next_actions?: NextAction[];
  /**
   * 引数・フラグ・環境を変えれば、同じ文書についての同じ処理が成功しうるか。
   * 値は `code` ごとに 1 つ（`RETRYABLE`）。SPEC-WRITER-COMMON-ERRORS-002
   */
  retryable: boolean;
  /** 書くことがあるときだけ置く（SPEC-WRITER-COMMON-ERRORS-006・023） */
  detail?: ErrorDetail;
}

/**
 * ファイルシステムのエラーの細かい理由（SPEC-WRITER-COMMON-ERRORS-006）。
 * 🔴 pdf-reader-mcp の入力側（#49）と同じ値を使う。family で値をそろえる。
 */
export type FileSystemReason =
  | 'PERMISSION_DENIED'
  | 'NOT_A_DIRECTORY'
  | 'IS_A_DIRECTORY'
  | 'READ_ONLY_FILESYSTEM'
  | 'NO_SPACE'
  | 'FILESYSTEM_ERROR';

/** `detail` に置く項目 */
export interface ErrorDetail {
  /** ファイルシステムのエラーの理由。`PARENT_TREE` は、構造の親ツリーが条文に合わないこと（SPEC-WRITER-STRUCT-PARENT-TREE-003） */
  reason?:
    | FileSystemReason
    | 'PARENT_TREE'
    | 'NAME_TREE'
    | LocationReason
    // フォームの引数の誤り（SPEC-WRITER-COMMON-ERRORS-008）
    | 'UNKNOWN_FIELD'
    | 'VALUE_TYPE_MISMATCH'
    | 'UNKNOWN_OPTION'
    | 'FIELD_NOT_FILLABLE'
    // merge_pdfs の入力の合計が上限を超えた（SPEC-WRITER-COMMON-ERRORS-010）
    | 'TOTAL_INPUT_SIZE'
    // 読んでいるあいだに入力が変わった（SPEC-WRITER-COMMON-ERRORS-017）
    | 'FILE_CHANGED'
    // allowLargeFile でも天井を超える入力（SPEC-WRITER-COMMON-ERRORS-021）
    | 'OVER_CEILING';
  /** フォームの引数の誤り: 引数で渡されたフィールドの名前（008） */
  field?: string;
  /** `UNKNOWN_FIELD`: 文書のフィールド（最初の `LIMITS.ERROR_DETAIL_MAX_ITEMS` 件。全体の数は `count`） */
  availableFields?: { name: string; kind: string }[];
  /** `UNKNOWN_OPTION`: そのフィールドの選択肢（最初の `LIMITS.ERROR_DETAIL_MAX_ITEMS` 件。全体の数は `count`） */
  availableOptions?: string[];
  /** `FILE_TOO_LARGE`: 入力の大きさ（`TOTAL_INPUT_SIZE` のときは合計）。009・010 */
  sizeBytes?: number;
  /** `FILE_TOO_LARGE`: そのときの上限 */
  limitBytes?: number;
  /** `FILE_TOO_LARGE`: 上限を変える環境変数の名前 */
  envVar?: string;
  /** `FILE_TOO_LARGE`: `allowLargeFile: true` で編集できる大きさの天井（020・021） */
  ceilingBytes?: number;
  /** `FILE_TOO_LARGE`（`OVER_CEILING`）: 天井を変える環境変数の名前（021） */
  ceilingEnvVar?: string;
  /** 場所の規則（SPEC-WRITER-LOCATIONS）で断ったパスの引数の名前（配列の要素は `inputPaths/0`） */
  argument?: string;
  /** 場所の規則: 使える入力の置き場所（実際のパス） */
  inputDirs?: string[];
  /** 場所の規則: 出力先（実際のパス） */
  outputDir?: string;
  /** `AMBIGUOUS_PATH`: 相対パスが見つかった場所の候補（絶対パス） */
  candidates?: string[];
  /** `LOCATIONS_NOT_SET`・`OUTPUT_DIR_NOT_SET`: 見に行った設定ファイル */
  configPath?: string;
  /** 書けなかった（読めなかった）パス */
  path?: string;
  /** 元の例外の文（`EACCES: permission denied, open '…'` など） */
  cause?: string;
  /** 全書き直しで組み直せなかった入力と、書くはずだった出力 */
  inputPath?: string;
  outputPath?: string;
  /** `ENCRYPTED_PDF`: 暗号化の事実と、増分で書けるか（SPEC-WRITER-COMMON-ERRORS-023） */
  encryption?: EncryptionDetail;
  /** `ENCRYPTION_PERMISSION_DENIED`: 暗号化辞書の `P`（ISO 32000-2 §7.6.4.2 Table 21） */
  p?: number;
  /** `ENCRYPTION_PERMISSION_DENIED`: そのツールが要る `P` のビット（Table 22 の番号・昇順） */
  requiredBits?: number[];
  /** `ENCRYPTION_PERMISSION_DENIED`: 要るビットのうち、`P` で 0 のもの（昇順） */
  missingBits?: number[];
  /**
   * `SIGNED_PDF`・署名辞書を持つ `ENCRYPTED_PDF`: 入力の `/ByteRange` の配列を、このファイルの上での
   * 配置で分けた数（SPEC-WRITER-COMMON-ERRORS-012・013・018・023）
   */
  byteRanges?: {
    readonly found: number;
    readonly fits: number;
    readonly doesNotFit: number;
    readonly notChecked: number;
  };
  /**
   * `FONT_REQUIRED`・`MISSING_GLYPH`: 原因の字の `U+XXXX`（重複なし・出てきた順・
   * 最初の `LIMITS.ERROR_DETAIL_MAX_CHARACTERS` 字まで）。SPEC-WRITER-COMMON-ERRORS-007
   */
  characters?: string[];
  /**
   * `reason: PARENT_TREE`: 親ツリーで見つけた、条文に合わない形の種類（normativepdf の `PARENT_TREE_ANOMALY_KINDS`）。
   * `reason: NAME_TREE`: 添付の名前の木で見つけた種類（normativepdf の `TREE_ANOMALY_KINDS`）
   */
  anomalies?: string[];
  /**
   * `FONT_REQUIRED`・`MISSING_GLYPH`: 原因の字の数（重複なし。`characters` を切っても全体の数）。
   * `UNKNOWN_FIELD`・`UNKNOWN_OPTION`: フィールド・選択肢の全体の数（008）
   */
  count?: number;
}

/** `ENCRYPTED_PDF` の `detail.encryption`（SPEC-WRITER-COMMON-ERRORS-023） */
export interface EncryptionDetail {
  /** 空の利用者パスワードで鍵を導けたか（ISO 32000-2 §7.6.4.3。節は暗号の改訂で分かれる） */
  readonly keyDerived: boolean;
  /** 暗号化辞書の `V`・`R`・`P`（鍵を導けたときだけ） */
  readonly v?: number;
  readonly r?: number;
  readonly p?: number;
  /** `preserveSignatures: true` の編集を、暗号化した増分更新として書ける文書か */
  readonly appendable: boolean;
  /** `appendable` が `false` の理由 */
  readonly reason?:
    | 'KEY_NOT_DERIVED'
    | 'UNSUPPORTED_ENCRYPTION'
    | 'PERMS_MISMATCH'
    | 'BROKEN_CHAIN';
}

/**
 * `retryable` の値。**code ごとに 1 つ**で、エラーを作る箇所では選ばせない
 * （0.23.2 までは作る箇所ごとに書くか決めていて、書かないエラーがあった。#14）。
 *
 * 決め方は verify 0.33.0 と同じ「同じ文書についての同じ処理が成功しうるか」。
 * - `DOC_NOT_FOUND` は false（verify と §2.3 の例に合わせた。2026-11-05 決定）
 * - `FONT_NOT_FOUND` は true（別のフォントのパスを渡せば同じ文書を処理できる）
 * - `ENCRYPTED_PDF` は false（writer には password 引数が無い）
 *
 * `Record` なので、code を足して値を書き忘れると型検査で落ちる。
 */
export const RETRYABLE: Readonly<Record<WriterErrorCode, boolean>> = {
  INVALID_ARGUMENT: true,
  FONT_REQUIRED: true,
  FONT_NOT_FOUND: true,
  MISSING_GLYPH: true,
  SIGNED_PDF: true,
  TAGGED_PDF: true,
  // 上限は環境変数で変えられる（SPEC-WRITER-COMMON-ERRORS-009。0.35.x までは定数で false）
  FILE_TOO_LARGE: true,
  DOC_NOT_FOUND: false,
  INVALID_PDF: false,
  ENCRYPTED_PDF: false,
  ENCRYPTION_PERMISSION_DENIED: false,
  UNSUPPORTED_PDF_FEATURE: false,
  INTERNAL_ERROR: false,
};

/** コード・ヒント・next_actions を運ぶ writer 固有の Error */
export class PdfWriterError extends Error {
  constructor(
    message: string,
    public readonly code: WriterErrorCode,
    public readonly options: {
      hint?: string;
      next_actions?: NextAction[];
      detail?: ErrorDetail;
    } = {},
  ) {
    super(message);
    this.name = 'PdfWriterError';
  }
}

const ERRNO_REASON: Readonly<Record<string, FileSystemReason>> = {
  EACCES: 'PERMISSION_DENIED',
  EPERM: 'PERMISSION_DENIED',
  ENOTDIR: 'NOT_A_DIRECTORY',
  // `mkdir(…, { recursive: true })` は、作るはずのフォルダーの位置にファイルがあると
  // ENOTDIR ではなく EEXIST を返す（Node 22 で実測）。書き出しで EEXIST が出るのはこの場合だけ
  EEXIST: 'NOT_A_DIRECTORY',
  EISDIR: 'IS_A_DIRECTORY',
  EROFS: 'READ_ONLY_FILESYSTEM',
  ENOSPC: 'NO_SPACE',
};

const REASON_TEXT: Readonly<Record<FileSystemReason, string>> = {
  PERMISSION_DENIED: 'permission denied',
  NOT_A_DIRECTORY: 'a part of the path is a file, not a folder',
  IS_A_DIRECTORY: 'the path is a folder',
  READ_ONLY_FILESYSTEM: 'the file system is read-only',
  NO_SPACE: 'no space left on the device',
  FILESYSTEM_ERROR: 'the file system refused the write',
};

/**
 * 出力のファイルを書けなかったときのエラー（SPEC-WRITER-COMMON-ERRORS-006）。
 *
 * 0.23.x は `writeFile` の例外を素通しして `INTERNAL_ERROR` にしていた。書けないのは
 * サーバーの故障ではなく、出力先を変えるか権限を直せば同じ処理が通る状況なので、
 * family の決定（2026-11-06）どおり `INVALID_ARGUMENT`（`retryable: true`）にする。
 * 名指すのは**出力のパス**（入力のパスではない）。
 */
export function outputWriteError(path: string, error: unknown): PdfWriterError {
  const errno = (error as { code?: unknown } | null)?.code;
  const reason = (typeof errno === 'string' && ERRNO_REASON[errno]) || 'FILESYSTEM_ERROR';
  const cause = error instanceof Error ? error.message : String(error);
  return new PdfWriterError(
    `Cannot write the output file "${path}": ${REASON_TEXT[reason]}${typeof errno === 'string' ? ` (${errno})` : ''}`,
    'INVALID_ARGUMENT',
    {
      hint: 'Pass another outputFile / outputFolder (relative to PDF_OUTPUT_DIR), or ask the user to fix the permissions of the output folder.',
      detail: { reason, path, cause },
    },
  );
}

/** {@link fileChangedError} の `error` の文に入る語（テストと判定に使う） */
export const FILE_CHANGED_MARK = 'changed while it was being read';

/**
 * 範囲ごとに読んでいるあいだに入力のファイルが書き換わった（SPEC-WRITER-COMMON-ERRORS-017。
 * pdf-verify-mcp の SPEC-VERIFY-COMMON-ERRORS-007 と同じ形）。
 *
 * 🔴 `INTERNAL_ERROR` にしない。増分更新は入力の複製の後ろに追記分を足すので、
 *    開いたときと違うファイルを複製すると、追記分のオフセットが合わない出力になる。
 *    それを書かないために止めたのであって、サーバーの故障ではない。
 */
export function fileChangedError(path: string, cause: string): PdfWriterError {
  return new PdfWriterError(`The input file "${path}" ${FILE_CHANGED_MARK}.`, 'INVALID_ARGUMENT', {
    hint:
      'Call the same tool again once the file is no longer being written. An incremental update ' +
      'copies the input and appends to the copy, so the input has to stay the same while it is read.',
    detail: { reason: 'FILE_CHANGED', path, cause },
  });
}

/** {@link fileChangedError} の例外か。途中の catch で別のエラーに包まないために使う。 */
export function isFileChanged(error: unknown): error is PdfWriterError {
  return (
    error instanceof PdfWriterError &&
    (error.options.detail as ErrorDetail | undefined)?.reason === 'FILE_CHANGED'
  );
}

/** 引数エラーの短縮形（validation.ts / page-spec.ts の大量の検査で使う） */
export function invalidArg(message: string): PdfWriterError {
  return new PdfWriterError(message, 'INVALID_ARGUMENT');
}

/** 投げられた値を family 形式のエラー応答へ変換する */
export function toStructuredError(error: unknown): WriterServiceError {
  // 読める場所と出力先の規則（0.35.0。src/services/locations.ts は reader・verify と同じファイル）
  if (error instanceof LocationError) {
    return {
      error: error.message,
      code: error.code,
      retryable: RETRYABLE[error.code],
      hint: error.hint,
      detail: { ...(error.detail as ErrorDetail), reason: error.reason },
    };
  }
  if (error instanceof PdfWriterError) {
    const out: WriterServiceError = {
      error: error.message,
      code: error.code,
      retryable: RETRYABLE[error.code],
    };
    if (error.options.hint) out.hint = error.options.hint;
    if (error.options.next_actions && error.options.next_actions.length > 0) {
      out.next_actions = error.options.next_actions;
    }
    if (error.options.detail && Object.keys(error.options.detail).length > 0) {
      out.detail = error.options.detail;
    }
    return out;
  }
  if (error instanceof Error) {
    return { error: error.message, code: 'INTERNAL_ERROR', retryable: RETRYABLE.INTERNAL_ERROR };
  }
  return { error: String(error), code: 'INTERNAL_ERROR', retryable: RETRYABLE.INTERNAL_ERROR };
}

/**
 * よく使う next_actions のプリセット（writer のガード解除フラグ群）
 *
 * 🔴 `action` と `example` は pdf-publish Skill（references/error-codes.md）が分岐と
 * 再試行に使う。値を変えない。`reason` は英語で書く（§2.3・F-10。
 * SPEC-WRITER-COMMON-ERRORS-003）。
 */
/**
 * `preserveSignatures`（増分更新で署名を残す）を受け取るツール（`SIGNED_PDF` の `next_actions` の文に使う）。
 * 🔴 0.42.0 までは文に 4 つ（add_annotation / set_metadata / add_bookmarks / tag_form_fields）だけを
 *    書いていて、後から対応したツールが抜けていた。`registry.test.ts` が、公開している引数と
 *    この一覧が一致することを確かめる。
 */
export const PRESERVE_SIGNATURES_TOOLS = [
  'add_annotation',
  'set_metadata',
  'add_bookmarks',
  'tag_form_fields',
  'ensure_tagged',
  'ensure_pdfa',
  'attach_file',
  'stamp_page_numbers',
  'add_watermark',
] as const;

/**
 * `preserveSignatures` を引数に持たないツールの `SIGNED_PDF` から、その呼び直しを外す
 * （SPEC-WRITER-COMMON-ERRORS-026。#102）。
 *
 * 0.44.1 までは、`rotate_pages` などの拒否にも `retry_with_preserveSignatures` と
 * `example: { preserveSignatures: true }` が入っていて、そのとおりに呼ぶと
 * `INVALID_ARGUMENT`（知らない引数）になった。
 */
export function signedGuidanceFor(
  toolName: string,
  structured: WriterServiceError,
): WriterServiceError {
  if (structured.code !== 'SIGNED_PDF') return structured;
  if ((PRESERVE_SIGNATURES_TOOLS as readonly string[]).includes(toolName)) return structured;
  const next = (structured.next_actions ?? []).filter(
    (a) => a.action !== 'retry_with_preserveSignatures',
  );
  const note =
    `${toolName} rewrites the whole file and has no preserveSignatures argument. The tools that can ` +
    `write to a signed file as an incremental update, with preserveSignatures: true, are ` +
    `${PRESERVE_SIGNATURES_TOOLS.join(' / ')}.`;
  return {
    ...structured,
    hint: structured.hint ? `${structured.hint} ${note}` : note,
    ...(next.length > 0 ? { next_actions: next } : {}),
  };
}

export const NEXT_ACTIONS = {
  /** 同じツールを `allowLargeFile: true` で呼び直す手（SPEC-WRITER-COMMON-ERRORS-020） */
  allowLargeFile: (): NextAction => ({
    action: 'allow_large_file',
    reason:
      'Call the same tool again with the same arguments and allowLargeFile: true to edit this input once without changing the server settings. Memory use grows with the input. Ask the user before doing so.',
    example: { arguments: { allowLargeFile: true } },
  }),
  /** 天井を上げる手（SPEC-WRITER-COMMON-ERRORS-021） */
  raiseSizeCeiling: (envVar: string, mib: number): NextAction => ({
    action: 'raise_size_ceiling',
    reason: `Set ${envVar} (in MiB) to at least the value in example.env where the server is started, restart the server, then call the same tool again.`,
    example: { env: { [envVar]: String(mib) } },
  }),
  preserveSignatures: (): NextAction => ({
    action: 'retry_with_preserveSignatures',
    reason:
      'The edit can be appended as an incremental update, which leaves the existing bytes ' +
      `unchanged (ISO 32000-2 §12.8.1 NOTE 1). Supported by ${PRESERVE_SIGNATURES_TOOLS.join(' / ')} ` +
      '(tagged documents included; ensure_pdfa only when the PDF version stays the same). Add ' +
      '"preserveSignatures": true and call again.',
    example: { preserveSignatures: true },
  }),
  /**
   * 暗号化された入力に出す同じ手。対応ツールの一覧は、暗号化した増分を書くツールだけにする
   * （`ensure_pdfa` は暗号化文書を断る。SPEC-WRITER-INCREMENTAL-UPDATE-006）。
   */
  preserveSignaturesEncrypted: (tools: readonly string[]): NextAction => ({
    action: 'retry_with_preserveSignatures',
    reason:
      'The edit can be appended as an encrypted incremental update, which leaves the existing bytes ' +
      `unchanged (ISO 32000-2 §12.8.1 NOTE 1). On an encrypted file this is supported by ${tools.join(' / ')} ` +
      "(tagged documents included), as far as the document's permissions (/P) allow the edit. Add " +
      '"preserveSignatures": true and call again.',
    example: { preserveSignatures: true },
  }),
  allowBreakingSignatures: (): NextAction => ({
    action: 'retry_with_allowBreakingSignatures',
    reason:
      'Only if invalidating the signatures by rewriting the whole file is acceptable: call again with the same arguments ' +
      'plus "allowBreakingSignatures": true.',
    example: { allowBreakingSignatures: true },
  }),
  allowBreakingTags: (): NextAction => ({
    action: 'retry_with_allowBreakingTags',
    reason:
      'Only if breaking PDF/UA conformance is acceptable: call again with ' +
      '"allowBreakingTags": true.',
    example: { allowBreakingTags: true },
  }),
  provideFontPath: (): NextAction => ({
    action: 'retry_with_fontPath',
    reason:
      'Characters outside WinAnsiEncoding (Japanese, for example) need an embedded font. Pass a ' +
      '.ttf/.otf file as "fontPath", or set the PDF_WRITER_FONT environment variable.',
    example: { fontPath: '/path/to/NotoSansJP-Regular.otf' },
  }),
  changeMissingGlyphPolicy: (): NextAction => ({
    action: 'retry_with_onMissingGlyph',
    reason:
      'The text has characters the font does not contain. Pass a different font, or set ' +
      '"onMissingGlyph" to "replace" (substitute 〓, or ? when the font lacks 〓, and warn) or ' +
      '"ignore" (draw a blank in their place and warn).',
    example: { onMissingGlyph: 'replace' },
  }),
  checkFilePath: (path?: string): NextAction => ({
    action: 'verify_file_path',
    reason: 'Check that the file path is correct and absolute, and that the file exists.',
    example: path ? { inputPath: path } : undefined,
  }),
} as const;
