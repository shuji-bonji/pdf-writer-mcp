/**
 * 編集パスの入口 — Phase 3（pdf-lib 撤去）の L4′.1。
 *
 * `editor.ts` の `loadForEdit` に対応する。**分けたのは、返す器が違うから**である ——
 * `loadForEdit` は pdf-lib の `PDFDocument` を返し、これは normativepdf の
 * `PdfDocumentEditor` を返す。移行のあいだは 2 本を並べ、サービスを 1 つずつ
 * こちらへ寄せる。両方が無くなるのは L4′.7（`pdf-lib` を dependencies から外すとき）。
 *
 * **旧入口には無く、ここにあるもの:**
 *
 * 1. **暗号化の拒否。** 旧入口は pdf-lib が投げる例外の文言を `/encrypt/i` で見ていた
 *    （`editor.ts`）。normativepdf 0.6.1 は `/Encrypt` があっても**オブジェクトストリームを
 *    読むときにしか**断らず、古典 xref の暗号化文書は素通りした（実測: コーパスの
 *    暗号化 4 本のうち 2 本が `open` も `save` も通った）。0.8.0 からは、鍵を導ける文書
 *    （利用者パスワードが空）は開いて復号し、導けない文書は `EncryptionError` で断る。
 *    だから断る経路は 2 つある —— 開けた文書は trailer の `/Encrypt` を見て断り、
 *    開けなかった文書は例外の**型**で暗号化と判定する（文面は "encrypt" を含まない）。
 * 2. **回復読み。** `/Prev` の鎖が切れている文書は、最新の節しか xref に載らない
 *    （§7.5.6:「増分更新の相互参照節は変更・置換・削除されたオブジェクトの項目だけを含む」）。
 *    その結果ページツリーに届かず、`pages()` が**例外を投げずに 0 件を返す**。
 *    ファイル全体から `startxref` を拾って節を重ね、届く形にしてから返す。
 *
 * **回復は仕様ではない。** ISO 32000-2 に「壊れた相互参照表を走査で回復せよ」という条文は
 * 無い（`damaged` / `reconstruct` を引いても該当が無い）。だから回復は writer の方針であり、
 * normativepdf には持ち込まない（handoff §6）。ライブラリ側は `PdfDocument` の構築子と
 * `readXrefSectionAt` と `PdfDocumentEditor.of` を公開しているので、部品は揃っている。
 *
 * 🔴 **重ね方は推量である。** §7.5.6 が言う「最新のコピー」は**鎖の順**であって
 * バイト位置の順ではない。鎖が切れている文書ではその順が読めないので、
 * ここでは「オフセットの昇順 = 古い順」と見なしている。推量であることは 2 つの形で表す:
 *
 * - 返り値の `xref.kind` が `'recovered'` になり、拾えた節と拾えなかった節を名前で持つ
 * - `chainStop` を**そのまま引き継ぐ**ので、`PdfDocumentEditor.save()`（全書き直し）は
 *   引き続き `TruncatedHistoryError` で断る。**推量を出力に焼き付けない**ためで、
 *   回復した文書に書けるのは増分更新（元のバイト列を残す）だけである
 */

import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  type ByteInput,
  dictGet,
  EncryptionError,
  PdfDocument,
  PdfDocumentEditor,
  readXrefSectionAt,
  type XrefEntry,
} from 'normativepdf';
import {
  MAX_FILE_SIZE_CEILING_ENV,
  MAX_FILE_SIZE_ENV,
  MIB,
  maxInputPdfBytes,
  maxInputPdfCeilingBytes,
} from '../constants.js';
import { type EncryptionDetail, NEXT_ACTIONS, PdfWriterError } from '../errors.js';
import type { CommonEditOptions } from '../types/index.js';
import { logger } from '../utils/logger.js';
import {
  describeEncryption,
  ENCRYPTED_APPEND_TOOLS,
  type EncryptedAppendPolicy,
  missingPermissionBits,
  requiredPermissionBits,
} from './encrypted-append.js';
import { type FileByteSource, openFileByteSource } from './file-byte-source.js';
import { largeFileAllowed, recordLargeFile } from './large-file.js';
import {
  type ByteRangeCounts,
  type ByteView,
  countByteRanges,
  countSignatureDictionaries,
  viewOfBytes,
  viewOfSource,
} from './signature-scan.js';
import { isTaggedDoc } from './tagged-cos.js';

const CTX = 'EditOpen';

/** 回復読みで拾えた節 1 つ */
export interface RecoveredSection {
  /** ファイル先頭からのバイト位置（`origin` を足した絶対位置） */
  readonly offset: number;
  /** その節が載せていた項目数 */
  readonly entries: number;
}

/** 回復読みで拾えなかった節 1 つ */
export interface UnreadableSection {
  readonly offset: number;
  readonly reason: string;
}

/**
 * xref をどう組んだか。
 *
 * `'chain'` = 文書が `/Prev` で繋いだ順に歩き切れた（normativepdf が組んだもの）。
 * `'recovered'` = 鎖が切れていたので `startxref` を走査して重ねた **推量**。
 */
export type XrefSource =
  | { readonly kind: 'chain' }
  | {
      readonly kind: 'recovered';
      /** 鎖が止まった理由（`prev-zero` / `unreadable` / `cyclic` / `malformed`） */
      readonly stop: string;
      /** 重ねた節（オフセット昇順 = 古い順と**見なした**順） */
      readonly sections: readonly RecoveredSection[];
      /** 読めなかった節 */
      readonly unreadable: readonly UnreadableSection[];
      /** 鎖だけで届いた項目数 → 重ねたあとの項目数 */
      readonly entriesBefore: number;
      readonly entriesAfter: number;
    };

/**
 * 入力が使っていた相互参照の形。**書き戻すときはこれに合わせる。**
 *
 * 全書き直しは中身を変えない操作なので、**構造の形も変えない**のが既定であるべきである。
 * 相互参照ストリーム（§7.5.8）の文書を古典テーブル（§7.5.4）で書き戻すのは条文には
 * 反しないが、`/Type /XRef` を期待する読み手と、圧縮オブジェクトを使えるという
 * 性質を黙って落とす。実測でも、旧実装（pdf-lib）との差はここだけで
 * **オブジェクト数が 2 減る**（ObjStm 1 + XRef 1）形で出た。
 *
 * **形を決めるのは最新の節である**（SPEC-WRITER-REWRITE-XREF-FORM-001・002）。最新の節が
 * テーブルなら、圧縮オブジェクトがあっても、テーブルで、オブジェクトストリームを使わずに書く。
 * この形の入力は、ハイブリッド参照の文書（§7.5.8.4。最新の trailer の `/XRefStm` が
 * 相互参照ストリームを指す）と、相互参照ストリームの文書にテーブルの節が追記された文書である。
 * 圧縮オブジェクトは相互参照ストリームでしか指せない（§7.5.7 NOTE 3）ので、
 * 「テーブル + オブジェクトストリーム」という組は書けない。0.33.0 までは、2 つの項目を
 * 別々の観測から決めてこの組を作り、全体を書き直す編集がすべて `INVALID_PDF` になっていた（#54）。
 */
export interface SourceForm {
  /** 最新の節が `/Type /XRef` を持っていたか（§7.5.8.1） */
  readonly xref: 'table' | 'stream';
  /**
   * 書き戻すときにオブジェクトストリーム（§7.5.7）を使うか。最新の節が相互参照ストリームで、
   * 圧縮オブジェクトが 1 つでもあったときだけ `true`
   */
  readonly objectStreams: boolean;
}

export interface OpenedForEdit {
  readonly editor: PdfDocumentEditor;
  readonly absPath: string;
  /**
   * 入力。`preserveSignatures: true` で開いたときは範囲ごとに読む読み口
   * （SPEC-WRITER-INCREMENTAL-UPDATE-001）、それ以外はファイル全体のバイト列。
   * 🔴 読み口のときに全体を `read(0, length)` しない。全体が要る処理は全体を書き直す編集だけで、
   *    その編集は読み口で開かない
   */
  readonly input: ByteInput;
  /** 入力の長さ（バイト） */
  readonly length: number;
  /** 範囲ごとに読んでいるときの読み口。書き換わりの確認（017）に使う。全体を読んだときは null */
  readonly source: FileByteSource | null;
  readonly xref: XrefSource;
  /** 入力が使っていた形。`saveOpened` の既定になる */
  readonly form: SourceForm;
  /**
   * 入力の `/ByteRange` の配列を、このファイルの上での配置で分けた数
   * （SPEC-WRITER-COMMON-ERRORS-018・012）。出口が成功の応答の `warnings` に使う
   */
  readonly byteRanges: ByteRangeCounts;
  /**
   * 暗号化された文書か（SPEC-WRITER-INCREMENTAL-UPDATE-006）。`true` のときは増分更新でだけ書き、
   * 足す文字列とストリームを文書の鍵で暗号化する
   */
  readonly encrypted: boolean;
}

/** 入力が使っていた相互参照の形を読み取る */
function readSourceForm(base: PdfDocument): SourceForm {
  // 相互参照ストリームの文書では、`base.trailer` はそのストリームの辞書そのもの
  const type = dictGet(base.trailer, 'Type');
  const xref = type?.kind === 'name' && type.value === 'XRef' ? 'stream' : 'table';
  // 最新の節がテーブルなら、圧縮オブジェクトがあってもオブジェクトストリームは使わない
  if (xref === 'table') return { xref, objectStreams: false };
  for (const entry of base.xref.values()) {
    if (entry.type === 'compressed') return { xref, objectStreams: true };
  }
  return { xref, objectStreams: false };
}

/** 入力の先頭 `n` バイト */
export function headOf(opened: Pick<OpenedForEdit, 'input'>, n: number): Uint8Array {
  const { input } = opened;
  return input instanceof Uint8Array ? input.subarray(0, n) : input.read(0, n);
}

/** 入力を走査の形にする */
function viewOf(input: ByteInput): ByteView {
  return input instanceof Uint8Array ? viewOfBytes(input) : viewOfSource(input);
}

/** `startxref` が指している位置を、ファイル全体から拾う（重複は畳む） */
function scanStartxrefOffsets(bytes: Uint8Array): number[] {
  // latin1 で文字列にするのはバイト長を保つため（UTF-8 だと位置がずれる）
  const text = Buffer.from(bytes).toString('latin1');
  const found = new Set<number>();
  for (const m of text.matchAll(/startxref\s+(\d+)/g)) {
    const value = Number(m[1]);
    if (Number.isSafeInteger(value) && value > 0) found.add(value);
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * 鎖が切れている文書の xref を組み直す。
 *
 * 重ねる順は「オフセットの昇順」だが、**最後に鎖で歩けた分を上から置く** ——
 * 鎖で届いた項目は「最新である」と文書自身が言っているもので、
 * 走査で拾った節はその隙間を埋めるだけにする。
 */
async function recoverXref(
  base: PdfDocument,
  bytes: Uint8Array,
): Promise<{
  merged: Map<number, XrefEntry>;
  sections: RecoveredSection[];
  unreadable: UnreadableSection[];
}> {
  const merged = new Map<number, XrefEntry>();
  const sections: RecoveredSection[] = [];
  const unreadable: UnreadableSection[] = [];

  for (const offset of scanStartxrefOffsets(bytes)) {
    try {
      const section = await readXrefSectionAt(bytes, offset, base.origin);
      sections.push({ offset, entries: section.entries.size });
      for (const [num, entry] of section.entries) merged.set(num, entry);
    } catch (error) {
      unreadable.push({ offset, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  // 鎖で歩けた分が勝つ
  for (const [num, entry] of base.xref) merged.set(num, entry);

  return { merged, sections, unreadable };
}

/** 署名辞書の数を文にする */
function signatureCountText(found: number): string {
  return `${found} signature dictionar${found === 1 ? 'y' : 'ies'} (/ByteRange)`;
}

const ENCRYPTION_REASON_TEXT: Record<NonNullable<EncryptionDetail['reason']>, string> = {
  KEY_NOT_DERIVED: 'the key cannot be derived from the empty user password',
  UNSUPPORTED_ENCRYPTION:
    'it does not use the Standard security handler with V 5, R 6 and AESV3 for strings, streams and embedded files',
  PERMS_MISMATCH:
    'its /Perms entry does not agree with /P (ISO 32000-2 §7.6.4.4), so pdf-writer-mcp cannot tell which permissions apply',
  BROKEN_CHAIN:
    'its /Prev chain of cross-reference sections is broken, and the recovery reading cannot be combined with encryption',
};

/**
 * 暗号化された文書の拒否（SPEC-WRITER-COMMON-ERRORS-022・023。#10・F-08・#95）。
 *
 * - `detail.encryption` に、鍵を導けたか・`V`・`R`・`P`・増分で書けるか・書けない理由を書く
 * - `retry_with_preserveSignatures` は、呼び直せば通るときだけ案内する（`retry`）
 * - 🔴 署名辞書を持つ文書に復号のコマンドを案内しない。復号はファイル全体を書き直すので、
 *    `/ByteRange` が指すバイトが残らない（§12.8.1）
 */
function encryptedError(
  absPath: string,
  encryption: EncryptionDetail,
  byteRanges: ByteRangeCounts,
  context: {
    /** このツールが暗号化した増分を書けるか */
    toolAppends: boolean;
    /** `preserveSignatures: true` で呼び直せば通るか */
    retry: boolean;
    /** 呼び直しても `P` が許さないときの、足りないビット */
    missingBits?: readonly number[];
    cause?: string;
  },
): PdfWriterError {
  const signed = byteRanges.found > 0;
  const detail = { encryption, ...(signed ? { byteRanges } : {}) };
  const readOnly = 'To only read it, pdf-reader-mcp and pdf-verify-mcp read it as it is.';
  const signedNote = signed
    ? ` The file also holds ${signatureCountText(byteRanges.found)}. Decrypting it outside this server rewrites the whole ` +
      'file, so the bytes that /ByteRange points to would not remain (ISO 32000-2 §12.8.1).'
    : '';
  const appendTools = `${ENCRYPTED_APPEND_TOOLS.join(' / ')} with preserveSignatures: true`;

  if (!encryption.keyDerived) {
    return new PdfWriterError(
      `"${absPath}" is encrypted and the key cannot be derived from the empty user password ` +
        `(ISO 32000-2 §7.6.4.3)${context.cause ? `: ${context.cause}` : ''}`,
      'ENCRYPTED_PDF',
      {
        hint: signed
          ? `pdf-writer-mcp takes no password, so it cannot open this file.${signedNote} pdf-verify-mcp can read it when given the password.`
          : 'pdf-writer-mcp takes no password. Decrypt it with the user password outside this server (for example: qpdf --password=<user password> --decrypt in.pdf out.pdf), then pass the decrypted copy. pdf-verify-mcp can read it when given the password.',
        detail,
      },
    );
  }

  const head = `"${absPath}" is encrypted (trailer /Encrypt is present; ISO 32000-2 §7.5.5 Table 15).`;
  // SPEC-WRITER-COMMON-ERRORS-027: P のビット 4（値 8。§7.6.4.2 Table 22）が 0 の文書に、
  // 復号の例を書かない。文書が許していない変更のために、許可を外す手を案内することになる。
  const modifyAllowed = encryption.p === undefined || (encryption.p & 0b1000) !== 0;
  const decryptOutside = signed
    ? signedNote
    : modifyAllowed
      ? ' It opens with the empty user password, so it can be decrypted outside this server (for example: qpdf --decrypt in.pdf out.pdf) and the decrypted copy edited.'
      : ` The document's permissions (/P ${encryption.p}) do not allow changes to its contents (bit 4 of ISO 32000-2 §7.6.4.2 Table 22 is 0), so no way to edit it is suggested here.`;

  if (!encryption.appendable) {
    const why = ENCRYPTION_REASON_TEXT[encryption.reason ?? 'UNSUPPORTED_ENCRYPTION'];
    return new PdfWriterError(
      `${head} pdf-writer-mcp writes to an encrypted file only as an encrypted incremental update, and it cannot do so for this file: ${why}.`,
      'ENCRYPTED_PDF',
      { hint: `pdf-writer-mcp cannot edit this file.${decryptOutside} ${readOnly}`, detail },
    );
  }

  if (!context.toolAppends) {
    return new PdfWriterError(
      `${head} This tool rewrites the whole file, which would mean encrypting every string and stream again; pdf-writer-mcp does not do that.`,
      'ENCRYPTED_PDF',
      {
        hint:
          `Edits that can be appended as an encrypted incremental update are ${appendTools}, ` +
          `as far as the document's permissions (/P) allow them.${decryptOutside} ${readOnly}`,
        detail,
      },
    );
  }

  if (!context.retry) {
    return new PdfWriterError(
      `${head} pdf-writer-mcp does not rewrite an encrypted file as a whole, and the document's permissions ` +
        `(/P ${encryption.p}) do not allow this edit as an incremental update either ` +
        `(bit ${(context.missingBits ?? []).join(', ')} of ISO 32000-2 §7.6.4.2 Table 22 is 0).`,
      'ENCRYPTED_PDF',
      {
        hint: `pdf-writer-mcp opens the file with user access (the empty user password) and keeps to its permissions. ${readOnly}`,
        detail,
      },
    );
  }

  return new PdfWriterError(
    `${head} pdf-writer-mcp does not rewrite an encrypted file as a whole, but it can append this edit as an ` +
      "incremental update whose strings and streams are encrypted with the document's key (ISO 32000-2 §7.5.6, §7.6.2).",
    'ENCRYPTED_PDF',
    {
      hint:
        'Call the same tool again with preserveSignatures: true. On an encrypted file the flag means ' +
        '"append an incremental update", whether or not the file is signed. The existing bytes stay as they are.',
      next_actions: [NEXT_ACTIONS.preserveSignaturesEncrypted(ENCRYPTED_APPEND_TOOLS)],
      detail,
    },
  );
}

/**
 * 暗号化辞書の `P` が許さない操作の拒否（SPEC-WRITER-COMMON-ERRORS-024・025。#95）。
 *
 * 🔴 復号のコマンドと `allowBreakingSignatures` を案内しない。許可を回避する手になる。
 */
function permissionDeniedError(
  absPath: string,
  p: number,
  requiredBits: number[],
  missingBits: number[],
): PdfWriterError {
  return new PdfWriterError(
    `"${absPath}" is encrypted and its permissions (/P ${p}) do not allow this edit: ` +
      `bit ${missingBits.join(', ')} of ISO 32000-2 §7.6.4.2 Table 22 is 0 (this tool needs bit ${requiredBits.join(', ')}).`,
    'ENCRYPTION_PERMISSION_DENIED',
    {
      hint:
        'pdf-writer-mcp opens the file with user access (the empty user password) and keeps to the ' +
        'permissions the document gives to user access. Bit 4 covers changes to the contents, bit 6 ' +
        'annotations and form fields, bit 11 document assembly such as bookmarks. ' +
        'To only read the file, pdf-reader-mcp and pdf-verify-mcp read it as it is.',
      detail: { p, requiredBits, missingBits },
    },
  );
}

/**
 * 署名辞書を持つ文書の拒否（SPEC-WRITER-COMMON-ERRORS-013・016。#45）。
 *
 * どの配列もこのファイルの上で合わない文書（`doesNotFit === found`）には
 * `preserveSignatures` を案内しない。増分更新は既存のバイトを書き換えないが、
 * `/ByteRange` が指すバイトがもうこのファイルに無いので、残す対象が無い。
 */
function signedError(absPath: string, byteRanges: ByteRangeCounts): PdfWriterError {
  const detail = { byteRanges };
  if (byteRanges.doesNotFit === byteRanges.found) {
    return new PdfWriterError(
      `"${absPath}" holds ${byteRanges.found} signature dictionar${byteRanges.found === 1 ? 'y' : 'ies'} (/ByteRange), ` +
        'but none of the /ByteRange arrays fits this file: each one points outside the file or not at ' +
        'the < and > around /Contents (ISO 32000-2 §12.8.1). An incremental update would have no ' +
        'signed bytes to leave in place, so preserveSignatures is refused.',
      'SIGNED_PDF',
      {
        hint:
          'The file looks rewritten after it was signed. If the file as it was before it was rewritten ' +
          'is still available, use that one. pdf-verify-mcp (verify_signatures) checks the signatures.',
        next_actions: [NEXT_ACTIONS.allowBreakingSignatures()],
        detail,
      },
    );
  }
  return new PdfWriterError(
    `"${absPath}" holds ${byteRanges.found} signature dictionar${byteRanges.found === 1 ? 'y' : 'ies'} (/ByteRange). ` +
      'Rewriting the whole file changes the bytes that /ByteRange points to.',
    'SIGNED_PDF',
    {
      next_actions: [NEXT_ACTIONS.preserveSignatures(), NEXT_ACTIONS.allowBreakingSignatures()],
      detail,
    },
  );
}

/** ファイルの大きさ。調べられないとき（無い・読めない）は null（開く処理が理由を返す）。 */
export async function fileSize(absPath: string): Promise<number | null> {
  try {
    return (await stat(absPath)).size;
  } catch {
    return null;
  }
}

/** 大きさをバイト数（3 桁ごとのコンマ）で書き、MiB の概数（小数 1 桁）を括弧に入れて添える。 */
function formatSize(bytes: number): string {
  return `${bytes.toLocaleString('en-US')} bytes (${Number((bytes / MIB).toFixed(1))} MiB)`;
}

/**
 * 入力の PDF が大きさの上限を超えたときの例外（SPEC-WRITER-COMMON-ERRORS-009・010。
 * pdf-agent-stack#67）。
 *
 * 🔴 文に MiB の概数だけを書かない。0.35.1 は `100MB, max 100MB` と書いた（上限を 400 バイト
 *    超えたファイル）。
 * 🔴 `example.env` の値は、大きさを MiB に直して切り上げた整数。判定は「上限より大きい」なので、
 *    大きさがちょうど整数の MiB のときもその値で通る。
 *
 * @param params.totalOf `merge_pdfs` の入力の合計で断るときの、入力の数（010）
 */
export function fileTooLargeError(params: {
  sizeBytes: number;
  limitBytes: number;
  totalOf?: number;
  /** `allowLargeFile: true` で編集できる天井（020）。渡すと `allow_large_file` を先に案内する */
  ceilingBytes?: number;
}): PdfWriterError {
  const { sizeBytes, limitBytes, totalOf, ceilingBytes } = params;
  const enough = Math.ceil(sizeBytes / MIB);
  const subject = totalOf === undefined ? 'The file is' : `The ${totalOf} input files total`;
  return new PdfWriterError(
    `${subject} ${formatSize(sizeBytes)}, over this server's limit of ${formatSize(limitBytes)}.`,
    'FILE_TOO_LARGE',
    {
      hint:
        "The limit is this server's own setting, not a limit of the PDF format (ISO 32000-2 " +
        `Annex C). To edit ${totalOf === undefined ? 'this file' : 'these files together'}, set ` +
        `the environment variable ${MAX_FILE_SIZE_ENV} (in MiB) to ${enough} or more in the ` +
        'configuration that starts this server, then start the server again. An edit that rewrites ' +
        'the whole file holds the whole input in memory, so memory use grows with the input (about ' +
        `twice its size${totalOf === undefined ? '' : '; for merge_pdfs, twice the total of the inputs'}). ` +
        'set_metadata, add_annotation, add_bookmarks and attach_file with preserveSignatures: true ' +
        'and outputFile read the input in parts, do not hold it whole and are not limited by size ' +
        '(unless the cross-reference chain has to be recovered).' +
        (ceilingBytes === undefined
          ? ''
          : ` To edit it once without restarting, call the same tool again with allowLargeFile: true (inputs up to ${formatSize(ceilingBytes)}).`),
      next_actions: [
        ...(ceilingBytes === undefined ? [] : [NEXT_ACTIONS.allowLargeFile()]),
        {
          action: 'raise_size_limit',
          reason:
            `Set ${MAX_FILE_SIZE_ENV} (in MiB) to at least the value in example.env where the ` +
            'server is started, restart the server, then call the same tool again.',
          example: { env: { [MAX_FILE_SIZE_ENV]: String(enough) } },
        },
      ],
      detail: {
        ...(totalOf === undefined
          ? {}
          : { reason: 'TOTAL_INPUT_SIZE' as const, argument: 'inputPaths' }),
        sizeBytes,
        limitBytes,
        envVar: MAX_FILE_SIZE_ENV,
        ...(ceilingBytes === undefined ? {} : { ceilingBytes }),
      },
    },
  );
}

/**
 * `allowLargeFile: true` でも天井を超える入力（SPEC-WRITER-COMMON-ERRORS-021）。
 * `next_actions` は `raise_size_ceiling` だけ。`merge_pdfs` の合計でも `reason` は `OVER_CEILING`
 * にし、合計であることは `error` と `detail.argument` で示す。
 */
export function overCeilingError(params: {
  sizeBytes: number;
  limitBytes: number;
  ceilingBytes: number;
  totalOf?: number;
}): PdfWriterError {
  const { sizeBytes, limitBytes, ceilingBytes, totalOf } = params;
  const enough = Math.ceil(sizeBytes / MIB);
  const subject = totalOf === undefined ? 'The file is' : `The ${totalOf} input files total`;
  return new PdfWriterError(
    `${subject} ${formatSize(sizeBytes)}, over this server's ceiling of ${formatSize(ceilingBytes)} for edits with allowLargeFile.`,
    'FILE_TOO_LARGE',
    {
      hint:
        'allowLargeFile edits an input over the size limit only up to this ceiling. The ceiling ' +
        "is this server's own setting, not a limit of the PDF format (ISO 32000-2 Annex C). To " +
        `edit ${totalOf === undefined ? 'this file' : 'these files together'}, set the environment ` +
        `variable ${MAX_FILE_SIZE_CEILING_ENV} (in MiB) to ${enough} or more in the configuration ` +
        'that starts this server, then start the server again.',
      next_actions: [NEXT_ACTIONS.raiseSizeCeiling(MAX_FILE_SIZE_CEILING_ENV, enough)],
      detail: {
        reason: 'OVER_CEILING',
        ...(totalOf === undefined ? {} : { argument: 'inputPaths' }),
        sizeBytes,
        limitBytes,
        envVar: MAX_FILE_SIZE_ENV,
        ceilingBytes,
        ceilingEnvVar: MAX_FILE_SIZE_CEILING_ENV,
      },
    },
  );
}

/**
 * 入力の大きさ（`merge_pdfs` では合計）を基準と比べる（SPEC-WRITER-COMMON-ERRORS-009・010・019〜021）。
 *
 * - 基準以下なら何もしない
 * - いまの呼び出しが `allowLargeFile: true` で天井以下なら、承諾のうえで編集することを書いて通す
 * - `allowLargeFile: true` でも天井を超えるなら `OVER_CEILING` で断る
 * - `allowLargeFile` が無ければ、`allow_large_file` を先に案内して断る
 */
export function checkInputSize(sizeBytes: number, totalOf?: number): void {
  const limitBytes = maxInputPdfBytes();
  if (sizeBytes <= limitBytes) return;
  const ceilingBytes = maxInputPdfCeilingBytes();
  if (!largeFileAllowed()) {
    throw fileTooLargeError({ sizeBytes, limitBytes, totalOf, ceilingBytes });
  }
  if (sizeBytes > ceilingBytes) {
    throw overCeilingError({ sizeBytes, limitBytes, ceilingBytes, totalOf });
  }
  recordLargeFile({ sizeBytes, limitBytes, ceilingBytes, consent: 'argument' });
}

/**
 * 編集のために PDF を開く。署名ガード・サイズ上限・暗号化ガードを通し、
 * 鎖が切れていれば回復読みをしてから返す。
 */
export async function openForEdit(
  filePath: string,
  opts: CommonEditOptions & {
    preserveSignatures?: boolean;
    /**
     * 範囲ごとに読む増分更新で、大きさの上限を当てない（SPEC-WRITER-INCREMENTAL-UPDATE-005）。
     * メモリーが入力の大きさに左右されないと測った 4 ツール（set_metadata・add_annotation・
     * add_bookmarks・attach_file）だけが渡す。内容ストリームを書き換えるツールは渡さない
     */
    rangeReadWithoutSizeLimit?: boolean;
    /**
     * 暗号化した増分を書けるツールが、要る `P` のビットを渡す（SPEC-WRITER-COMMON-ERRORS-024）。
     * 渡さないツールは、暗号化文書を今までどおり `ENCRYPTED_PDF` で断る
     */
    encryptedAppend?: EncryptedAppendPolicy;
  },
): Promise<OpenedForEdit> {
  const absPath = resolve(filePath);
  // 🔴 大きさは、中身を読む前に比べる（SPEC-WRITER-COMMON-ERRORS-009）。0.35.x までは全体を
  //    読んでから比べていて、上限を超えるファイルも断る前にメモリーに載っていた
  //    ただし、4 ツールの範囲ごとに読む増分更新（出力のパスに書き、base64 で返さない）は、大きさで
  //    断らない（SPEC-WRITER-INCREMENTAL-UPDATE-005。pdf-agent-stack#74）。全体を読む回復読みの前に
  //    比べ直す
  const size = await fileSize(absPath);
  const rangeRead =
    opts.rangeReadWithoutSizeLimit === true &&
    opts.preserveSignatures === true &&
    !!opts.outputPath &&
    !opts.returnBase64;
  if (!rangeRead && size !== null) checkInputSize(size);
  // SPEC-WRITER-INCREMENTAL-UPDATE-001: 増分更新の編集は、入力を範囲ごとに読む
  let input: ByteInput;
  let source: FileByteSource | null = null;
  try {
    if (opts.preserveSignatures) {
      source = await openFileByteSource(absPath);
      input = source;
    } else {
      input = await readFile(absPath);
    }
  } catch {
    throw new PdfWriterError(`Cannot read PDF file: ${absPath}`, 'DOC_NOT_FOUND', {
      next_actions: [NEXT_ACTIONS.checkFilePath(absPath)],
    });
  }
  const length = input instanceof Uint8Array ? input.byteLength : input.length;
  // stat と読みのあいだにファイルが大きくなった場合の保険
  if (!rangeRead) checkInputSize(length);

  // 🔴 SPEC-WRITER-COMMON-ERRORS-022（#10・F-21・#95）: 暗号化を署名より先に確かめる。
  // 0.23.x は署名を先に見て SIGNED_PDF と preserveSignatures の再試行を案内し、
  // 案内どおりの再試行を ENCRYPTED_PDF で断っていた。実行できない再試行を案内しない。
  let editor: PdfDocumentEditor;
  try {
    editor = await PdfDocumentEditor.open(input);
  } catch (e) {
    source?.assertUnchanged();
    const cause = e instanceof Error ? e.message : String(e);
    // 🔴 文面ではなく型で見る。normativepdf 0.8.0 から、鍵を導けない文書（利用者
    // パスワード付き）は open が EncryptionError で断る。その文面は
    // "password does not match /U or /O …" で "encrypt" を含まない。文面だけを見ていた
    // ころは、これを INVALID_PDF（壊れたファイル）と報告していた。文面の照合は、
    // 型を持たない経路（オブジェクトストリームを読む段の名指し）のために残す
    const encrypted = e instanceof EncryptionError || /encrypt/i.test(cause);
    // SPEC-WRITER-COMMON-ERRORS-018: 暗号化された文書はオブジェクトを読めないことがあるので、
    // バイト列の走査で数える（/ByteRange と /SubFilter は平文）
    if (encrypted) {
      throw encryptedError(
        absPath,
        { keyDerived: false, appendable: false, reason: 'KEY_NOT_DERIVED' },
        countByteRanges(viewOf(input)),
        { toolAppends: opts.encryptedAppend !== undefined, retry: false, cause },
      );
    }
    throw new PdfWriterError(
      `Failed to parse PDF "${absPath}" (corrupted?): ${cause}`,
      'INVALID_PDF',
    );
  }

  // 🔴 暗号化は「読めたかどうか」では決まらない。§7.5.5 Table 15 の /Encrypt が
  // あれば、ストリームは暗号文のままなので、全体を書き戻すと中身が壊れる。
  // SPEC-WRITER-COMMON-ERRORS-022〜024・INCREMENTAL-UPDATE-006（#95）: 増分で書ける文書と
  // ツールで、`preserveSignatures: true` があり、`P` が許すときだけ先へ進む
  const encrypted = dictGet(editor.base.trailer, 'Encrypt') !== undefined;
  if (encrypted) {
    const encryption = describeEncryption(editor.base);
    const policy = opts.encryptedAppend;
    const refuse = (context: { retry: boolean; missingBits?: readonly number[] }) =>
      encryptedError(absPath, encryption, countByteRanges(viewOf(input)), {
        toolAppends: policy !== undefined,
        ...context,
      });
    if (policy === undefined || !encryption.appendable || encryption.p === undefined) {
      throw refuse({ retry: false });
    }
    const requiredBits = requiredPermissionBits(policy, await isTaggedDoc(editor));
    const missingBits = missingPermissionBits(encryption.p, requiredBits);
    source?.assertUnchanged();
    if (!opts.preserveSignatures) {
      throw refuse({ retry: missingBits.length === 0, missingBits });
    }
    if (missingBits.length > 0) {
      throw permissionDeniedError(absPath, encryption.p, requiredBits, missingBits);
    }
  }

  // SPEC-WRITER-COMMON-ERRORS-018・013・016: 暗号化されていない文書は、相互参照の間接オブジェクトの
  // うち /ByteRange と /Contents を持つ辞書を数え（verify と同じ規則）、署名辞書があれば断るかを決める。
  // 🔴 鎖が切れた文書では、回復読みの**後**の文書で数える。最新の節しか載っていない xref では、
  //    前の版で足した署名辞書に届かない（0.39.0 は回復の前に数えていて、6 つの署名を持つ
  //    実物の検体 dss-pades-5sigs-doctimestamp.pdf を 1 つと数えた。0.38.0 はバイト列の走査なので 6）
  const guardSignatures = async (target: PdfDocumentEditor): Promise<ByteRangeCounts> => {
    const counts = await countSignatureDictionaries(target, viewOf(input));
    source?.assertUnchanged();
    if (counts.found > 0) {
      const noneFits = counts.doesNotFit === counts.found;
      if (noneFits && opts.preserveSignatures) throw signedError(absPath, counts);
      if (!opts.allowBreakingSignatures && !opts.preserveSignatures) {
        throw signedError(absPath, counts);
      }
    }
    return counts;
  };

  const form = readSourceForm(editor.base);
  const stop = editor.base.chainStop;
  if (stop.kind === 'complete') {
    const byteRanges = await guardSignatures(editor);
    return {
      editor,
      absPath,
      input,
      length,
      source,
      xref: { kind: 'chain' },
      form,
      byteRanges,
      encrypted,
    };
  }

  // --- 回復読み ---
  // 壊れた文書だけの道なので、範囲ごとに読まず、全体を読む（ファイル全体から `startxref` を拾う。
  // 変更 range-read-incremental の「変えないもの」）
  // SPEC-WRITER-INCREMENTAL-UPDATE-005: 範囲ごとに読んでいた入力も、ここで全体を読むので上限を当てる
  checkInputSize(length);
  const bytes = input instanceof Uint8Array ? input : input.read(0, length);
  source?.assertUnchanged();
  const entriesBefore = editor.base.xref.size;
  const { merged, sections, unreadable } = await recoverXref(editor.base, bytes);
  const recoveredBase = new PdfDocument(
    bytes,
    editor.base.origin,
    editor.base.headerVersion,
    editor.base.version,
    editor.base.trailer,
    merged,
    stop, // 引き継ぐ = save() は引き続き断る
  );
  const recovered = PdfDocumentEditor.of(recoveredBase);
  // 署名の判定は、ページツリーに届くかより先（0.38.0 と同じ順）
  const byteRanges = await guardSignatures(recovered);

  const tree = await recovered.pageTree();
  if (!tree.reached) {
    throw new PdfWriterError(
      `"${absPath}" has a broken /Prev chain (${stop.kind}) and its page tree could not be reached ` +
        `even after scanning ${sections.length} cross-reference section(s).`,
      'INVALID_PDF',
      {
        hint: 'The file is missing the revisions that define its page tree; there is nothing to edit.',
      },
    );
  }

  logger.info(
    CTX,
    `Recovered a broken /Prev chain (${stop.kind}) in ${absPath}: ` +
      `${sections.length} section(s) scanned, ${unreadable.length} unreadable, ` +
      `xref ${entriesBefore} -> ${merged.size} entries, ${tree.pages.length} page(s) reached`,
  );

  return {
    editor: recovered,
    absPath,
    input: bytes,
    length,
    // 回復した文書は全体から組み直したので、複製の前後の確認（017）だけに読み口を残す
    source,
    form,
    byteRanges,
    // 暗号化文書は回復読みに来ない（`BROKEN_CHAIN` で断っている）
    encrypted: false,
    xref: {
      kind: 'recovered',
      stop: stop.kind,
      sections,
      unreadable,
      entriesBefore,
      entriesAfter: merged.size,
    },
  };
}
