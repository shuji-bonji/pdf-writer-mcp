/**
 * 編集パスの第 2 の出口（増分更新） — Phase 3（pdf-lib 撤去）の L4′.2 の 2 本目。
 *
 * `incremental.ts` の `buildIncrementalUpdate`（588 行のうち大半）に対応する。
 * **こちらは直列化も相互参照も書かない** —— それは `PdfDocumentEditor.appendUpdate`
 * （§7.5.6）が持っている。ここに残るのは **writer の方針**だけである（handoff §6）:
 *
 * - `/ID` の第 2 要素を更新する（§14.4）
 * - 出力の規約（`outputPath` / `returnBase64` / `EditResult`）を旧出口と揃える
 *
 * **書くオブジェクトの集合を呼び出し側が申告しない。** 旧実装は
 * 「`sinceObjectNumber` より大きい番号 + 呼び出し側が渡した `dirtyRefs`」を書いており、
 * 既存オブジェクトを変えたら申告が要った（`pageContentDirtyRefs` /
 * `catalogNamesDirtyRefs` の 69 行がその申告を組み立てていた）。
 * `PdfDocumentEditor` では変更が `set` / `allocate` / `delete` / `setTrailerEntry` しか
 * 通らないので、**触ったものがそのままオーバレイ = 書く集合**になる。
 * 申告漏れという欠陥クラスが表現不能になる。
 *
 * ⚠️ **DocMDP（§12.8.2.2）の判定はここに無い。** `findDocMdpPermission` は
 * まだ pdf-lib の文書を取る（`incremental.ts`）。最初の preserveSignatures 付きツールを
 * この出口へ寄せるときに COS 版へ移すこと —— 移し忘れると、認証署名の許可レベルを
 * 見ないまま追記する。
 *
 * ⚠️ **前方バイト同一性（ADR-0005）は測ってある**（handoff §3.13）:
 * 古典 xref テーブル / 相互参照ストリームの両方、および `origin > 0`（B-22 の回帰）で、
 * 出力の先頭 `original.length` バイトが入力と一致し、`/Prev` が旧 `startxref` を指し、
 * 新規オブジェクトが元 trailer の `/Size` 以上の番号を使うことを実測した。
 */

import { createHash, randomBytes } from 'node:crypto';
import { appendFile, copyFile, mkdir, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  type ByteInput,
  ByteWriter,
  type CosObject,
  dictGet,
  type EditorUpdateOptions,
  type PdfDocumentEditor,
  writeIndirectObject,
} from 'normativepdf';
import { documentDate } from '../config.js';
import { fileChangedError, outputWriteError, PdfWriterError } from '../errors.js';
import type { CommonEditOptions, EditResult } from '../types/index.js';
import { logger } from '../utils/logger.js';
import type { OpenedForEdit } from './edit-open.js';
import { cryptoRandom } from './encrypted-append.js';
import { FILE_BLOCK_SIZE, openFileByteSource } from './file-byte-source.js';
import { touchModificationDate } from './mod-date.js';
import { describeOutput } from './output-declares.js';
import { writeOutputFile } from './output-write.js';
import { appendedWarnings } from './signature-scan.js';

/**
 * `/ID` の第 2 要素を更新する（§14.4）。
 *
 * R-14.4-11 は第 1 要素を「文書が作られたときのもの」として**保持**させ、
 * 第 2 要素は更新のたびに変えることを要求する。§14.4 の NOTE は
 * 「計算は再現可能である必要はない」と言っているので、旧実装と同じく
 * **元バイト列と、この更新が書くオブジェクト**から決める
 * （旧実装は追記済みのバイト列を混ぜていたが、追記の版付けは
 * `appendUpdate` が行うので、こちらは書く前に決まるものだけを混ぜる）。
 *
 * `/ID` を持たない文書には何もしない —— 無いものを足すのは §14.4 の要求ではなく、
 * `/ID` の有無そのものが `ensure_pdfa` の報告の根拠になっている。
 */
function updateFileId(editor: PdfDocumentEditor, original: ByteInput): void {
  const id = dictGet(editor.trailer(), 'ID');
  if (id?.kind !== 'array' || id.items.length < 1) return;

  const digest = createHash('md5'); // §14.4 が例示するダイジェスト（暗号用途ではない）
  // SPEC-WRITER-INCREMENTAL-UPDATE-003: 元のバイト列は塊ごとに読む。値は全体を一度に
  // 渡したときと同じ（MD5 は入力の区切り方に依らない）
  if (original instanceof Uint8Array) {
    digest.update(original);
  } else {
    for (let at = 0; at < original.length; at += FILE_BLOCK_SIZE) {
      digest.update(original.read(at, Math.min(original.length, at + FILE_BLOCK_SIZE)));
    }
  }
  for (const { objectNumber, generationNumber, object } of editor.changed()) {
    const out = new ByteWriter();
    writeIndirectObject(out, objectNumber, generationNumber, object);
    digest.update(out.toUint8Array());
  }
  // 🔴 ダイジェスト**そのもの**（16 バイト）を書く。16 進の文字列を
  // バイト列として書くと 32 バイトになり、`<…>` の中身が 64 桁に膨らむ
  // （2026-08-15 に `tests/incremental.test.ts` の §14.4 の判定が見つけた）
  const permanent = id.items[0] as CosObject;
  editor.setTrailerEntry('ID', {
    kind: 'array',
    items: [permanent, { kind: 'string', bytes: new Uint8Array(digest.digest()), form: 'hex' }],
  });
}

/**
 * 変更を増分更新として追記し、元のバイト列を残したまま保存する（§7.5.6）。
 *
 * 出力の規約は `saveOpened`（全書き直しの出口）と同じ。
 */
export async function appendOpened(
  opened: OpenedForEdit,
  opts: CommonEditOptions,
): Promise<EditResult> {
  const { editor } = opened;

  if (!editor.dirty) {
    throw new PdfWriterError(
      `Nothing changed in "${opened.absPath}", so there is no incremental update to append. ` +
        'ISO 32000-2 §7.5.6 describes a section that names the objects an update changed.',
      'INTERNAL_ERROR',
    );
  }

  // 出口 2 本で同じにする —— 旧経路も preserve 枝で `touchModificationDate` を呼んでいた。
  // **`/ID` より先**に打つ: `/ID` のダイジェストは「この更新が書くオブジェクト」から取るので、
  // `/Info` の変更が含まれていなければならない
  // SPEC-WRITER-OUTPUT-VERSION-011・012・013: XMP があれば `xmp:ModifyDate` も同じ時刻にする
  // （追記する節に XMP のストリームが 1 つ増える）。認証署名つきの文書でも同じに書く
  const dateWarnings = await touchModificationDate(editor, documentDate(editor));
  updateFileId(editor, opened.input);

  // SPEC-WRITER-INCREMENTAL-UPDATE-001: 出力のパスに書くだけなら、入力の複製の後ろに
  // 追記分だけを足す。base64 で返すとき（004）と、回復読みで全体を読んだ入力は今までどおり
  if (opts.outputPath && !opts.returnBase64 && !(opened.input instanceof Uint8Array)) {
    return appendToCopy(opened, resolve(opts.outputPath), dateWarnings);
  }

  let bytes: Uint8Array;
  try {
    // 追記する節の形は**直前の節に合わせる**（`edit-open.ts` の `SourceForm`）
    const result = await editor.appendUpdate(updateOptions(opened));
    bytes = result.bytes;
  } catch (e) {
    throw appendError(opened, e);
  }
  opened.source?.checkFile();

  const pageCount = (await editor.pages()).length;
  const result: EditResult = {
    pageCount,
    bytes: bytes.length,
    incremental: true,
    output: await describeOutput(bytes),
  };
  // SPEC-WRITER-COMMON-ERRORS-013: 合わない配列・判定しなかった配列の数を書く
  const warnings = [...dateWarnings, ...appendedWarnings(opened.byteRanges)];
  if (warnings.length > 0) result.warnings = warnings;

  if (opts.outputPath) {
    const abs = resolve(opts.outputPath);
    await writeOutputFile(abs, bytes);
    result.path = abs;
    logger.info(
      'Output',
      `Appended an incremental update: ${abs} (${bytes.length} bytes, ${pageCount} pages)`,
    );
  }

  if (opts.returnBase64 || !opts.outputPath) {
    result.base64 = Buffer.from(bytes).toString('base64');
  }

  return result;
}

/**
 * 追記する節の形は直前の節に合わせる。暗号化された文書では、足す文字列とストリームを
 * 文書の鍵で暗号化するための乱数を渡す（SPEC-WRITER-INCREMENTAL-UPDATE-006・007）。
 */
function updateOptions(opened: OpenedForEdit): EditorUpdateOptions {
  return opened.encrypted
    ? { xref: opened.form.xref, random: cryptoRandom }
    : { xref: opened.form.xref };
}

function appendError(opened: OpenedForEdit, e: unknown): PdfWriterError {
  if (e instanceof PdfWriterError) return e;
  const cause = e instanceof Error ? e.message : String(e);
  return new PdfWriterError(
    `Failed to append an incremental update to "${opened.absPath}": ${cause}`,
    'INVALID_PDF',
  );
}

/**
 * 入力のファイルを出力のフォルダーの一時ファイルに複製し、追記分を足してから出力のパスに置く
 * （SPEC-WRITER-INCREMENTAL-UPDATE-001・002、COMMON-ERRORS-017）。
 *
 * 🔴 出力のパスに直接書かない。`overwrite: true` で入力と同じパスを指すと、複製の元を
 *    自分で消すことになる。一時ファイルに書き終えてから `rename` で置き換えるので、
 *    途中で失敗しても出力のパスにあったファイルは変わらない（002）。
 * 🔴 複製の前と後に、入力の大きさと更新時刻を開いたときと比べる（017）。開いたときと
 *    違うファイルを複製すると、追記分のオフセットが合わない出力になる。
 */
async function appendToCopy(
  opened: OpenedForEdit,
  abs: string,
  dateWarnings: readonly string[],
): Promise<EditResult> {
  const { editor, source } = opened;
  let section: Awaited<ReturnType<PdfDocumentEditor['appendUpdateSection']>>;
  try {
    section = await editor.appendUpdateSection(updateOptions(opened));
  } catch (e) {
    source?.assertUnchanged();
    throw appendError(opened, e);
  }
  const pageCount = (await editor.pages()).length;

  const temp = join(dirname(abs), `.${basename(abs)}.${randomBytes(6).toString('hex')}.tmp`);
  let tempCreated = false;
  try {
    try {
      await mkdir(dirname(abs), { recursive: true });
    } catch (error) {
      throw outputWriteError(abs, error);
    }
    source?.checkFile();
    try {
      tempCreated = true;
      await copyFile(opened.absPath, temp);
    } catch (error) {
      throw outputWriteError(abs, error);
    }
    source?.checkFile();
    const copied = (await stat(temp)).size;
    if (copied !== section.originalLength) {
      // 複製のあいだに書き換わって、元に戻った場合など（大きさと時刻の比較をすり抜けた）
      source?.checkFile();
      throw fileChangedError(
        opened.absPath,
        `copied ${copied} bytes, expected ${section.originalLength}`,
      );
    }
    try {
      await appendFile(temp, section.appended);
      await rename(temp, abs);
      tempCreated = false;
    } catch (error) {
      throw outputWriteError(abs, error);
    }
  } finally {
    if (tempCreated) await unlink(temp).catch(() => undefined);
  }

  const total = section.originalLength + section.appended.length;
  const written = await openFileByteSource(abs);
  const result: EditResult = {
    pageCount,
    bytes: total,
    incremental: true,
    output: await describeOutput(written),
    path: abs,
  };
  // SPEC-WRITER-COMMON-ERRORS-013: 合わない配列・判定しなかった配列の数を書く
  const warnings = [...dateWarnings, ...appendedWarnings(opened.byteRanges)];
  if (warnings.length > 0) result.warnings = warnings;
  logger.info(
    'Output',
    `Appended an incremental update: ${abs} (${total} bytes, +${section.appended.length}, ${pageCount} pages)`,
  );
  return result;
}
