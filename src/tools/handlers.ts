/**
 * Tool ハンドラ群 + ディスパッチ用 Map
 *
 * 新しいツールを追加するときは:
 *   1. validation.ts に Zod スキーマ（shape + フルスキーマ）を追加
 *   2. definitions.ts のレジストリに 1 エントリ追加
 *   3. handleXxx 関数を実装し、下の toolHandlers に 1 行追加
 *
 * 引数検査は Zod（validation.ts）に一元化。MCP SDK も shape で検証するが、
 * オブジェクト横断の refine はフルスキーマ側にしか無いため parseArgs を必ず通す。
 */

import type { ZodObject, z } from 'zod';
import { buildPdf } from '../services/builder.js';
import { addAnnotation } from '../services/edit-annotation.js';
import { attachFileToPdf } from '../services/edit-attach.js';
import { addBookmarks } from '../services/edit-bookmarks.js';
import { ensurePdfa } from '../services/edit-ensure-pdfa.js';
import { ensureTagged } from '../services/edit-ensure-tagged.js';
import { fillForm, flattenFormTool as flattenForm } from '../services/edit-form.js';
import { setMetadata } from '../services/edit-metadata.js';
import { addWatermark, stampPageNumbers } from '../services/edit-stamp.js';
import { tagFormFields } from '../services/edit-tag-form.js';
import {
  deletePages,
  extractPages,
  mergePdfs,
  reorderPages,
  splitPdf,
} from '../services/page-ops-cos.js';
import { rotatePages } from '../services/page-rotate.js';
import { renderMarkdown } from '../services/renderers/markdown.js';
import { renderTable } from '../services/renderers/table.js';
import { renderText } from '../services/renderers/text.js';
import type {
  AttachResult,
  CreateResult,
  EditResult,
  EnsurePdfaResult,
  EnsureTaggedResult,
  FormResult,
  SplitResult,
  StampResult,
  TagFormFieldsResult,
  WatermarkResult,
} from '../types/index.js';
import {
  AddAnnotationSchema,
  AddBookmarksSchema,
  AddWatermarkSchema,
  AttachFileSchema,
  CreateMarkdownSchema,
  CreateTableSchema,
  CreateTextSchema,
  DeletePagesSchema,
  EnsurePdfaSchema,
  EnsureTaggedSchema,
  ExtractPagesSchema,
  FillFormSchema,
  FlattenFormSchema,
  MergePdfsSchema,
  parseArgs,
  ReorderPagesSchema,
  RotatePagesSchema,
  SetMetadataInputSchema,
  SetMetadataSchema,
  SplitPdfSchema,
  StampPageNumbersSchema,
  TagFormFieldsSchema,
  withSetMetadataRules,
} from '../utils/validation.js';
import { toInternalArgs, toPublicSchema } from './public-args.js';

export async function handleCreateTextPdf(args: unknown): Promise<CreateResult> {
  const a = parseArgs(CreateTextSchema, args);
  return buildPdf(a, [a.text], (engine, loaded, [text]) => renderText(engine, text, loaded));
}

export async function handleCreateMarkdownPdf(args: unknown): Promise<CreateResult> {
  const a = parseArgs(CreateMarkdownSchema, args);
  // 題名の H1 を描くなら本文の見出しはその次から、描かないなら本文の最初の見出しを H1 にする
  const titleDrawn = a.title !== undefined && a.drawTitle !== false;
  return buildPdf(a, [a.markdown], (engine, loaded, [markdown]) =>
    renderMarkdown(engine, markdown, loaded, titleDrawn ? 1 : 0),
  );
}

export async function handleCreateTablePdf(args: unknown): Promise<CreateResult> {
  const a = parseArgs(CreateTableSchema, args);
  // ポリシー適用のためセルを平坦化して渡し、render 内で元の形に戻す
  const cells = [...a.headers, ...a.rows.flat()];
  return buildPdf(a, cells, (engine, _loaded, texts) => {
    // 標準フォントで描けない字は、buildPdf がセルを含む全入力に assertRenderable を当てて
    // 先に断っている（SPEC-WRITER-STANDARD-FONT-ENCODING-004）。0.25.1 まではここにも
    // 同じ判定を書いていたが、一度も届いていなかった
    const headers = texts.slice(0, a.headers.length);
    const rows: string[][] = [];
    let i = a.headers.length;
    for (const row of a.rows) {
      rows.push(texts.slice(i, i + row.length));
      i += row.length;
    }
    renderTable(engine, headers, rows);
  });
}

// ---------------------------------------------------------------------------
// 編集系（Tier A）
// ---------------------------------------------------------------------------

export async function handleSetMetadata(args: unknown): Promise<EditResult> {
  const a = parseArgs(SetMetadataSchema, args);
  return setMetadata(a);
}

export async function handleMergePdfs(args: unknown): Promise<EditResult> {
  const a = parseArgs(MergePdfsSchema, args);
  return mergePdfs(a.inputPaths, a);
}

export async function handleSplitPdf(args: unknown): Promise<SplitResult> {
  const a = parseArgs(SplitPdfSchema, args);
  return splitPdf(a.inputPath, a.ranges, a.outputDir, a.prefix, a);
}

export async function handleExtractPages(args: unknown): Promise<EditResult> {
  const a = parseArgs(ExtractPagesSchema, args);
  return extractPages(a.inputPath, a.pages, a);
}

export async function handleDeletePages(args: unknown): Promise<EditResult> {
  const a = parseArgs(DeletePagesSchema, args);
  return deletePages(a.inputPath, a.pages, a);
}

export async function handleReorderPages(args: unknown): Promise<EditResult> {
  const a = parseArgs(ReorderPagesSchema, args);
  return reorderPages(a.inputPath, a.order, a);
}

export async function handleRotatePages(args: unknown): Promise<EditResult> {
  const a = parseArgs(RotatePagesSchema, args);
  return rotatePages(a.inputPath, a.rotation, a.pages, a);
}

export async function handleAddBookmarks(args: unknown): Promise<EditResult> {
  const a = parseArgs(AddBookmarksSchema, args);
  return addBookmarks(a);
}

export async function handleAddAnnotation(args: unknown): Promise<EditResult> {
  const a = parseArgs(AddAnnotationSchema, args);
  return addAnnotation(a);
}

export async function handleAttachFile(args: unknown): Promise<AttachResult> {
  const a = parseArgs(AttachFileSchema, args);
  return attachFileToPdf(a);
}

export async function handleStampPageNumbers(args: unknown): Promise<StampResult> {
  const a = parseArgs(StampPageNumbersSchema, args);
  return stampPageNumbers(a);
}

export async function handleAddWatermark(args: unknown): Promise<WatermarkResult> {
  const a = parseArgs(AddWatermarkSchema, args);
  return addWatermark(a);
}

export async function handleFillForm(args: unknown): Promise<FormResult> {
  const a = parseArgs(FillFormSchema, args);
  return fillForm(a);
}

export async function handleFlattenForm(args: unknown): Promise<FormResult> {
  const a = parseArgs(FlattenFormSchema, args);
  return flattenForm(a);
}

export async function handleTagFormFields(args: unknown): Promise<TagFormFieldsResult> {
  const a = parseArgs(TagFormFieldsSchema, args);
  return tagFormFields(a);
}

export async function handleEnsureTagged(args: unknown): Promise<EnsureTaggedResult> {
  const a = parseArgs(EnsureTaggedSchema, args);
  return ensureTagged(a);
}

export async function handleEnsurePdfa(args: unknown): Promise<EnsurePdfaResult> {
  const a = parseArgs(EnsurePdfaSchema, args);
  return ensurePdfa(a);
}

/**
 * 公開の引数（`outputFile`・`outputFolder`・相対パス）を検査し、読める場所と出力先に照らして
 * 内部の引数（絶対パスの `outputPath`・`outputDir`）に直してから、ハンドラを呼ぶ
 * （SPEC-WRITER-LOCATIONS-001〜006）。読む・書く・フォルダーを作るより前に確かめる。
 * 確かめる箇所をここ 1 つにまとめ、ツールや引数を足したときに漏れない形にする。
 */
function guarded<T>(
  // biome-ignore lint/suspicious/noExplicitAny: ツールごとに形が違う ZodObject
  schema: ZodObject<any>,
  handler: (args: unknown) => Promise<T>,
  // biome-ignore lint/suspicious/noExplicitAny: 同上
  rules: (s: ZodObject<any>) => z.ZodType = (s) => s,
): (args: unknown) => Promise<T> {
  // オブジェクト横断の規則（set_metadata）も、場所の検査より前に当てる
  const publicSchema = rules(toPublicSchema(schema));
  return async (args: unknown) => {
    // 引数の形の誤り（Zod）を先に返す。パスの検査はその後、読む・書くより前
    const parsed = parseArgs(publicSchema, args) as Record<string, unknown>;
    return handler(toInternalArgs(parsed));
  };
}

/**
 * Tool ハンドラの Map（引数型は各ハンドラ側で検査するため any を許容）。
 * MCP から呼ばれるのはこの Map だけで、どれもパスの検査を通る
 */
// biome-ignore lint/suspicious/noExplicitAny: MCP 境界の引数は各ハンドラ側で検査する
export const toolHandlers: Record<string, (args: any) => Promise<unknown>> = {
  create_text_pdf: guarded(CreateTextSchema, handleCreateTextPdf),
  create_markdown_pdf: guarded(CreateMarkdownSchema, handleCreateMarkdownPdf),
  create_table_pdf: guarded(CreateTableSchema, handleCreateTablePdf),
  set_metadata: guarded(SetMetadataInputSchema, handleSetMetadata, (s) =>
    // biome-ignore lint/suspicious/noExplicitAny: 公開の形にも同じ規則を当てる
    withSetMetadataRules(s as any),
  ),
  merge_pdfs: guarded(MergePdfsSchema, handleMergePdfs),
  split_pdf: guarded(SplitPdfSchema, handleSplitPdf),
  extract_pages: guarded(ExtractPagesSchema, handleExtractPages),
  delete_pages: guarded(DeletePagesSchema, handleDeletePages),
  reorder_pages: guarded(ReorderPagesSchema, handleReorderPages),
  rotate_pages: guarded(RotatePagesSchema, handleRotatePages),
  add_bookmarks: guarded(AddBookmarksSchema, handleAddBookmarks),
  add_annotation: guarded(AddAnnotationSchema, handleAddAnnotation),
  attach_file: guarded(AttachFileSchema, handleAttachFile),
  stamp_page_numbers: guarded(StampPageNumbersSchema, handleStampPageNumbers),
  add_watermark: guarded(AddWatermarkSchema, handleAddWatermark),
  fill_form: guarded(FillFormSchema, handleFillForm),
  flatten_form: guarded(FlattenFormSchema, handleFlattenForm),
  tag_form_fields: guarded(TagFormFieldsSchema, handleTagFormFields),
  ensure_tagged: guarded(EnsureTaggedSchema, handleEnsureTagged),
  ensure_pdfa: guarded(EnsurePdfaSchema, handleEnsurePdfa),
};
