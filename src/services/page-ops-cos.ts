/**
 * ページ操作 5 本（merge / split / extract / delete / reorder）—— Phase 3 の L4′.2。
 *
 * 旧実装は `page-ops.ts`（pdf-lib の `copyPages`）。**5 本すべてが同じ受け皿を通る**ので
 * まとめて移した。1 本だけ移すと `doc-level.ts` が 2 つの器で二重に存在する（§3.25.4）。
 *
 * B-10a: 5 本は文書レベルのオブジェクトを運ばない。引き継ぎ自体は B-10b/c の課題だが、
 * **黙って落とさない**ことは守る —— 入力にあって出力に無いものを警告で報告する。
 *
 * 🔴 **出力の版は入力に合わせる（§7.5.2）。** 旧実装は pdf-lib の `create()` が書く
 * `%PDF-1.7` に固定されていた。PDF 2.0 の入力を抜き出すと実効版が下がる ——
 * `rotate_pages`（§3.11.3）や `add_annotation`（§3.23.3）と同じ欠陥である。
 */

import { basename, extname, join, resolve } from 'node:path';
import { PdfDocumentEditor } from 'normativepdf';
import { documentDate } from '../config.js';
import { LIMITS, maxInputPdfBytes } from '../constants.js';
import { invalidArg, PdfWriterError } from '../errors.js';
import type { CommonEditOptions, EditResult, SplitResult } from '../types/index.js';
import { logger } from '../utils/logger.js';
import { parsePageSpec } from '../utils/page-spec.js';
import { textString } from './cos.js';
import { type CopyContext, copyPagesInto, newCopyContext } from './cos-copy.js';
import { textOf } from './cos-read.js';
import {
  type CatalogView,
  carryDocumentLevel,
  catalogView,
  type DocLevelSurvey,
  docLevelLossWarnings,
  firstWinsWarning,
  mergeSurveys,
  surveyDocLevel,
  usesOptionalContent,
} from './doc-level.js';
import { checkInputSize, fileSize, type OpenedForEdit, openForEdit } from './edit-open.js';
import { infoKeys, removeInfoEntriesExcept, setInfoEntries } from './info-dict.js';
import { largeFileAllowed } from './large-file.js';
import { touchModificationDate } from './mod-date.js';
import { droppedLinksWarning, dropUnresolvedNamedLinks } from './named-links.js';
import { saveRawBytes } from './output-edited.js';
import { ensureFileIdentifier } from './pdfa-cos.js';
import { countByteRanges, rewrittenWarnings } from './signature-scan.js';
import {
  createXmpFromInfo,
  infoMoveValues,
  producerReplacedNote,
  syncXmpWithInfo,
} from './xmp-cos.js';

/** 基本メタデータを src から dst へ引き継ぐ（ページの複写は文書情報を運ばない） */
async function copyDocumentInfo(from: PdfDocumentEditor, to: PdfDocumentEditor): Promise<void> {
  const source = await readInfo(from);
  if (source === undefined) return;
  const entries: Array<readonly [string, ReturnType<typeof textString> | undefined]> = [];
  for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer'] as const) {
    const value = source.get(key);
    entries.push([key, value === undefined ? undefined : textString(value)]);
  }
  // `/CreationDate` は**元の文書の作成日時**であって、この操作の時刻ではない
  const created = source.get('CreationDate');
  entries.push(['CreationDate', created === undefined ? undefined : textString(created)]);
  await setInfoEntries(to, entries);
}

async function readInfo(editor: PdfDocumentEditor): Promise<Map<string, string> | undefined> {
  const trailer = editor.trailer();
  const raw = trailer.entries.get('Info');
  if (raw === undefined) return undefined;
  const info = await editor.resolve(raw);
  if (info.kind !== 'dict') return undefined;
  const out = new Map<string, string>();
  for (const [key, value] of info.entries) {
    const text = textOf(await editor.resolve(value));
    if (text !== undefined) out.set(key, text);
  }
  return out;
}

/** 入力の指定ページだけを持つ新しい文書を作る。 */
async function copyIntoNewDoc(
  opened: OpenedForEdit,
  pages1: number[],
): Promise<{ to: PdfDocumentEditor; ctx: CopyContext; warnings: string[] }> {
  // §7.5.2: 出力の版は入力に合わせる。既定の 1.7 に落とすと実効版が下がる
  const to = PdfDocumentEditor.create({ version: opened.editor.base.headerVersion });
  const ctx = newCopyContext(opened.editor, to);
  await copyPagesInto(ctx, pages1);
  await copyDocumentInfo(opened.editor, to);
  const carry = await carryDocumentLevel(ctx);
  return { to, ctx, warnings: carry.warnings };
}

/** 保存し、入力にあった文書レベル要素が出力で失われていれば warnings に載せる（B-10a）。 */
async function saveWithDocLevelWarnings(
  to: PdfDocumentEditor,
  opts: CommonEditOptions,
  tool: string,
  before: DocLevelSurvey,
  carryWarnings: string[] = [],
): Promise<EditResult> {
  // #38: 名前木を組み終えた出力で、名前が引けないリンクの行き先を外す
  const linkWarning = droppedLinksWarning(await dropUnresolvedNamedLinks(to));
  const warnings = [
    ...carryWarnings,
    ...(linkWarning ? [linkWarning] : []),
    ...(await lossWarnings(tool, before, to)),
  ];
  // §14.3.3 Table 349: `/ModDate` は「この文書が最後に変更された日時」。
  // ページを選び直した出力はここで生まれるので、書く前に入れる。XMP があれば
  // `xmp:ModifyDate` も同じ時刻にする（SPEC-WRITER-OUTPUT-VERSION-011・013）
  warnings.push(...(await touchModificationDate(to, documentDate(to))));
  await identifyIfPdf20(to);
  const bytes = await to.save();
  // SPEC-WRITER-COMMON-ERRORS-014: 複製したページの署名フィールドが署名辞書を運ぶことがある。
  // 運んだかどうかは出力で数える（出力はオブジェクトストリームを使わないので走査で見える）
  warnings.push(...rewrittenWarnings(countByteRanges(bytes).found));
  const result = await saveRawBytes(bytes, (await to.pages()).length, opts);
  if (warnings.length > 0) {
    logger.info('PageOps', `${tool}: document-level info was not carried over (see warnings)`);
    result.warnings = [...(result.warnings ?? []), ...warnings];
  }
  return result;
}

async function lossWarnings(
  tool: string,
  before: DocLevelSurvey,
  to: PdfDocumentEditor,
): Promise<string[]> {
  const after: CatalogView = await catalogView(to);
  return docLevelLossWarnings({
    tool,
    before,
    after,
    afterUsesOptionalContent: await usesOptionalContent(to),
  });
}

export async function mergePdfs(
  inputPaths: string[],
  opts: CommonEditOptions & { pdfVersion?: '1.7' | '2.0' },
): Promise<EditResult> {
  // 🔴 入力の合計にも上限を当て、どのファイルの中身も読む前に断る（SPEC-WRITER-COMMON-ERRORS-010）。
  //    使うメモリーは入力の合計とともに増える（199 MiB を 2 つで約 925 MiB。2026-12-13 測定）。
  //    0.35.x までは 1 ファイルごとの上限だけで、100 MiB 以下なら 50 個まで通った
  const sizes = await Promise.all(inputPaths.map((path) => fileSize(resolve(path))));
  const total = sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  if (largeFileAllowed()) {
    // allowLargeFile: true では合計を天井と比べる（019・021）。合計が天井以下なら各入力も天井以下
    checkInputSize(total, inputPaths.length);
  } else {
    // 1 つが単独で上限を超えるときは、そのファイルについて断る（009 の応答）
    const limit = maxInputPdfBytes();
    const single = sizes.find((size) => size !== null && size > limit);
    if (single !== undefined && single !== null) checkInputSize(single);
    checkInputSize(total, inputPaths.length);
  }

  const opened: OpenedForEdit[] = [];
  for (const path of inputPaths) opened.push(await openForEdit(path, opts));
  if (opened.length === 0) throw invalidArg('merge_pdfs needs at least one input');

  // SPEC-WRITER-OUTPUT-VERSION-001（#28）: 編集の出力は入力の版のまま。版を変えるのは
  // 明示した変換だけ。PDF 2.0 と 1.x が混ざると「入力の版」が 1 つに決まらないので、
  // pdfVersion で明示させる（ISO 32000-2 R-7.5.2-4: 2.0 の文書を書く処理系は版を 2.0 と示す）
  const versions = opened.map((o) => o.editor.base.version);
  const has20 = versions.some(isPdf20);
  const has1x = versions.some((v) => !isPdf20(v));
  const listing = opened.map((o, i) => `"${o.absPath}" is PDF ${versions[i]}`).join(', ');
  if (opts.pdfVersion === undefined && has20 && has1x) {
    throw new PdfWriterError(
      `The inputs mix PDF 2.0 and PDF 1.x (${listing}). Edits keep the version of their input, ` +
        'and here there is no single input version to keep.',
      'INVALID_ARGUMENT',
      {
        hint: 'Pass pdfVersion: "2.0" to convert the merged file to PDF 2.0 explicitly (a 1.x header cannot hold PDF 2.0 pages, ISO 32000-2 §7.5.2).',
        next_actions: [
          {
            action: 'retry_with_pdf_version',
            reason:
              'Merging into PDF 2.0 is an explicit conversion: the output gets a trailer /ID and its Info metadata moves to XMP (§14.3.3).',
            example: { pdfVersion: '2.0' },
          },
        ],
      },
    );
  }
  if (opts.pdfVersion === '1.7' && has20) {
    throw new PdfWriterError(
      `pdfVersion "1.7" was requested, but PDF 2.0 inputs are present (${listing}). ` +
        'A 1.7 header cannot hold a PDF 2.0 document (ISO 32000-2 R-7.5.2-4), and this server does not lower versions.',
      'INVALID_ARGUMENT',
      {
        hint: 'Pass pdfVersion: "2.0", or merge only the PDF 1.x inputs.',
        next_actions: [
          {
            action: 'retry_with_pdf_version',
            reason: 'Merge into PDF 2.0 instead.',
            example: { pdfVersion: '2.0' },
          },
        ],
      },
    );
  }

  // 版は明示されていればそれ、無ければ**先頭の入力**に合わせる（先勝ちの一部。1.x どうしは
  // 0.27.x と同じ）
  const to = PdfDocumentEditor.create({
    version: opts.pdfVersion ?? opened[0].editor.base.headerVersion,
  });
  const surveys: DocLevelSurvey[] = [];
  const carryWarnings: string[] = [];

  for (const [index, source] of opened.entries()) {
    surveys.push(surveyDocLevel(await catalogView(source.editor)));

    const ctx = newCopyContext(source.editor, to);
    const pages = await source.editor.pages();
    await copyPagesInto(
      ctx,
      pages.map((_, i) => i + 1),
    );

    // B-10b: 文書レベルの引き継ぎは**先勝ち**。採らなかったものはここで報告する ——
    // `docLevelLossWarnings` は「その機能が出力にあるか」しか見ないので、
    // 入力 1 の添付さえ運ばれていれば入力 2 の添付が消えても黙ってしまう
    const carry = await carryDocumentLevel(ctx);
    for (const warning of carry.warnings) {
      if (!carryWarnings.includes(warning)) carryWarnings.push(warning);
    }
    if (carry.skipped.length > 0) {
      carryWarnings.push(firstWinsWarning('merge_pdfs', carry.skipped, `"${source.absPath}"`));
    }
    if (index === 0) await copyDocumentInfo(source.editor, to);
  }

  // pdfVersion "2.0" は明示した変換。PDF 2.0 の書き方にする（§14.3.3: Info の文書メタデータは
  // CreationDate・ModDate 以外が非推奨。値は XMP に移す）。trailer /ID は save が書く
  if (opts.pdfVersion === '2.0') {
    const { moved, producerNote } = await moveInfoToXmp(to);
    const raised = versions.filter((v) => !isPdf20(v));
    if (raised.length > 0) {
      carryWarnings.push(
        `merge_pdfs: converted to PDF 2.0 as requested (inputs were ${[...new Set(versions)].join(', ')}).` +
          (moved.length > 0
            ? ` The Info entries ${moved.join(', ')} were moved to XMP with their values (ISO 32000-2 §14.3.3).`
            : '') +
          (producerNote !== null ? ` ${producerNote}` : ''),
      );
    }
  }

  logger.info('PageOps', `Merged ${inputPaths.length} PDFs (${(await to.pages()).length} pages)`);
  return saveWithDocLevelWarnings(to, opts, 'merge_pdfs', mergeSurveys(surveys), carryWarnings);
}

const isPdf20 = (version: string) => Number.parseFloat(version) >= 2;

/**
 * PDF 2.0 の出力に trailer `/ID` を書く（ISO 32000-2 Table 15 は 2.0 で Required）。
 * ページを複製して作る新しい文書は入力の trailer を引き継がないので、0.27.x までは
 * 2.0 の入力から作った出力にも `/ID` が無かった（#28 で見つけた）。
 * `/ModDate` を入れた後に呼ぶ（ダイジェストの材料に Info を含めるため）。
 */
async function identifyIfPdf20(to: PdfDocumentEditor): Promise<void> {
  if (isPdf20(to.base.headerVersion)) await ensureFileIdentifier(to);
}

/**
 * Info の `CreationDate`・`ModDate` 以外の値を XMP に移し、Info から除く。移した鍵を返す。
 * XMP があれば `syncXmpWithInfo`（既存の値を運び、無い値を Info から補う）、無ければ作る。
 */
async function moveInfoToXmp(
  editor: PdfDocumentEditor,
): Promise<{ moved: string[]; producerNote: string | null }> {
  const keys = (await infoKeys(editor)).filter((k) => k !== 'CreationDate' && k !== 'ModDate');
  if (keys.length === 0) return { moved: [], producerNote: null };
  // SPEC-WRITER-OUTPUT-VERSION-008（#49）: Creator は値のまま xmp:CreatorTool に、
  // pdf:Producer は writer の名前にする（入力の Producer は warnings に書く）
  const { instructed, inputProducer } = await infoMoveValues(editor);
  const synced = await syncXmpWithInfo(editor, undefined, instructed);
  if (!synced.updated) await createXmpFromInfo(editor, {}, instructed);
  const removed = await removeInfoEntriesExcept(editor, ['CreationDate', 'ModDate']);
  return {
    // Producer は値を移していない（置き換えた）ので、移した項目には数えない
    moved: removed.filter((key) => key !== 'Producer'),
    producerNote: removed.includes('Producer') ? producerReplacedNote(inputProducer) : null,
  };
}

export async function extractPages(
  inputPath: string,
  pages: string,
  opts: CommonEditOptions,
): Promise<EditResult> {
  const opened = await openForEdit(inputPath, opts);
  const total = (await opened.editor.pages()).length;
  const pageNums = parsePageSpec(pages, total);
  const before = surveyDocLevel(await catalogView(opened.editor));
  const { to, warnings } = await copyIntoNewDoc(opened, pageNums);
  return saveWithDocLevelWarnings(to, opts, 'extract_pages', before, warnings);
}

export async function deletePages(
  inputPath: string,
  pages: string,
  opts: CommonEditOptions,
): Promise<EditResult> {
  const opened = await openForEdit(inputPath, opts);
  const total = (await opened.editor.pages()).length;
  const del = new Set(parsePageSpec(pages, total));
  if (del.size >= total) {
    throw invalidArg(`Cannot delete all ${total} page(s) — the result would be an empty PDF`);
  }
  const keep: number[] = [];
  for (let n = 1; n <= total; n += 1) if (!del.has(n)) keep.push(n);
  const before = surveyDocLevel(await catalogView(opened.editor));
  const { to, warnings } = await copyIntoNewDoc(opened, keep);
  return saveWithDocLevelWarnings(to, opts, 'delete_pages', before, warnings);
}

export async function reorderPages(
  inputPath: string,
  order: number[],
  opts: CommonEditOptions,
): Promise<EditResult> {
  const opened = await openForEdit(inputPath, opts);
  const total = (await opened.editor.pages()).length;
  if (order.length !== total) {
    throw invalidArg(`order must list all ${total} page(s) exactly once, got ${order.length}`);
  }
  const seen = new Set<number>();
  for (const n of order) {
    if (!Number.isInteger(n) || n < 1 || n > total) {
      throw invalidArg(`order contains an invalid page number ${n} (1..${total})`);
    }
    if (seen.has(n)) throw invalidArg(`order contains page ${n} more than once`);
    seen.add(n);
  }
  const before = surveyDocLevel(await catalogView(opened.editor));
  const { to, warnings } = await copyIntoNewDoc(opened, order);
  return saveWithDocLevelWarnings(to, opts, 'reorder_pages', before, warnings);
}

export async function splitPdf(
  inputPath: string,
  ranges: string[],
  outputDir: string,
  prefix: string | undefined,
  opts: CommonEditOptions,
): Promise<SplitResult> {
  if (ranges.length > LIMITS.SPLIT_MAX_PARTS) {
    throw invalidArg(`Too many split parts (${ranges.length}, max ${LIMITS.SPLIT_MAX_PARTS})`);
  }
  const opened = await openForEdit(inputPath, opts);
  const total = (await opened.editor.pages()).length;
  const base = prefix ?? `${basename(opened.absPath, extname(opened.absPath))}-part`;
  const before = surveyDocLevel(await catalogView(opened.editor));

  const files: SplitResult['files'] = [];
  // 全パートが同じ入力から出るので損失も同じ。最初のパートで測り、結果全体に 1 度だけ載せる
  let warnings: string[] = [];
  // #38: 名前が引けないリンクはパートごとに違うので、パートごとの数を集める
  const droppedLinks: string[] = [];
  // SPEC-WRITER-COMMON-ERRORS-014: パートに運ばれた署名辞書の数（全パートの合計）
  let remaining = 0;
  for (const [index, range] of ranges.entries()) {
    const pageNums = parsePageSpec(range, total, `ranges[${index}]`);
    const { to, warnings: carry } = await copyIntoNewDoc(opened, pageNums);
    const dropped = await dropUnresolvedNamedLinks(to);
    if (dropped > 0) droppedLinks.push(`part ${index + 1}: ${dropped}`);
    if (index === 0) {
      warnings = [...carry, ...(await lossWarnings('split_pdf', before, to))];
    }
    const outputPath = join(outputDir, `${base}${index + 1}.pdf`);
    const dateWarnings = await touchModificationDate(to, documentDate(to));
    if (index === 0) warnings.push(...dateWarnings);
    await identifyIfPdf20(to);
    const partBytes = await to.save();
    remaining += countByteRanges(partBytes).found;
    const saved = await saveRawBytes(partBytes, (await to.pages()).length, { outputPath });
    files.push({
      path: saved.path as string,
      pageCount: saved.pageCount,
      bytes: saved.bytes,
      ...(saved.output !== undefined ? { output: saved.output } : {}),
    });
  }
  if (droppedLinks.length > 0) {
    warnings.push(
      'Removed the destination of link annotations whose named destination ' +
        `(ISO 32000-2 §12.3.2.4) is not in the part (${droppedLinks.join(', ')}): the ` +
        'annotations are kept, but they no longer point anywhere.',
    );
  }
  warnings.push(...rewrittenWarnings(remaining));
  logger.info('PageOps', `Split "${opened.absPath}" into ${files.length} file(s)`);
  return {
    files,
    count: files.length,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
