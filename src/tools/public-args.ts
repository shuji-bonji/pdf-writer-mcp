/**
 * 公開の引数（`tools/list` に出す形）と、ハンドラが受け取る内部の引数の橋渡し（0.35.0）。
 *
 * どこを読み、どこに書くかは利用者が起動時に目的ごとに決める（SPEC-WRITER-LOCATIONS-001〜006）。
 * - 読むパス（`inputPath`・`inputPaths`・`attachmentPath`・`fontPath`）は、入力の置き場所
 *   （`PDF_INPUT_DIRS`）か出力先（`PDF_OUTPUT_DIR`）の中だけ。相対パスはその場所を基準に探す
 * - 書く場所は `outputFile`（出力先からの相対パス）と `split_pdf` の `outputFolder` だけ。
 *   0.34.0 までの `outputPath`・`outputDir`（任意の絶対パス）は公開しない
 *
 * ハンドラ（`handleXxx`）とサービスは、今までどおり絶対パスの `outputPath`・`outputDir` を受け取る。
 * 公開の引数をここで解決して内部の引数に直すので、出力先の外に書く道はこの層を通らない限り無い。
 * MCP から呼ばれるのは `toolHandlers`（handlers.ts）だけで、どれもこの層を通る。
 */
import { basename, extname, join } from 'node:path';
import { type ZodObject, type ZodType, z } from 'zod';
import { LIMITS } from '../constants.js';
import {
  assertCanWrite,
  resolveOutputFile,
  resolveOutputFolder,
  resolveReadPath,
} from '../services/locations.js';

/** 読むパスの引数（文字列 1 つ） */
export const READ_PATH_ARGUMENTS = ['inputPath', 'attachmentPath', 'fontPath'] as const;
/** 公開するパスの引数すべて（`tools/list` と突き合わせる。tests/locations.test.ts） */
export const PUBLIC_PATH_ARGUMENTS = [
  ...READ_PATH_ARGUMENTS,
  'inputPaths',
  'outputFile',
  'outputFolder',
] as const;

const WHERE =
  'relative to the input folders or the output folder set when the server was started (PDF_INPUT_DIRS / PDF_OUTPUT_DIR; a relative path is looked up in each), or an absolute path inside them';

const zReadPath = z.string().min(1);

const PUBLIC_READ_FIELDS: Record<string, ZodType> = {
  inputPath: zReadPath.describe(`Path of the PDF to read: ${WHERE}.`),
  attachmentPath: zReadPath.describe(`Path of the file to embed: ${WHERE}.`),
  fontPath: zReadPath.describe(
    `Path of the font file to embed (.ttf / .otf): ${WHERE}. Required for characters outside WinAnsiEncoding (Japanese, for example). ` +
      '.ttc (TrueType Collection) is not supported. Can also be set via the PDF_WRITER_FONT environment variable.',
  ),
  inputPaths: z
    .array(zReadPath)
    .min(2)
    .max(LIMITS.MERGE_MAX_INPUTS)
    .describe(`Paths of the PDFs to merge (in merge order, 2 or more), each ${WHERE}.`),
};

const zOverwrite = z
  .boolean()
  .optional()
  .describe(
    'Replace an existing file. Default false: when the file already exists the call is refused (INVALID_ARGUMENT, detail.reason OUTPUT_EXISTS) and nothing is written.',
  );

const zOutputFile = z
  .string()
  .min(1)
  .optional()
  .describe(
    'Name of the PDF to write, relative to the output folder set when the server was started (PDF_OUTPUT_DIR), e.g. "report.pdf" or "2026/report.pdf". ' +
      'Must end with .pdf; missing subfolders are created; absolute paths and ".." are refused. ' +
      'When omitted, a base64 string is returned instead. Replaces outputPath (removed in 0.35.0).',
  );

const zOutputFolder = z
  .string()
  .min(1)
  .describe(
    'Folder for the parts, relative to the output folder set when the server was started (PDF_OUTPUT_DIR), e.g. "parts" or "." for the output folder itself. ' +
      'Missing subfolders are created. Replaces outputDir (removed in 0.35.0).',
  );

/**
 * 0.34.0 までの引数と、その代わりの引数。渡されたら、宣言に無いキーとして断ったうえで
 * 代わりの引数を案内する（`tools/list` には出さない。SPEC-WRITER-LOCATIONS-006）
 */
const REMOVED_ARGUMENTS: Readonly<Record<string, { replacement: string; how: string }>> = {
  outputPath: {
    replacement: 'outputFile',
    how: 'a file name relative to the output folder set when the server was started (PDF_OUTPUT_DIR), e.g. "report.pdf" or "2026/report.pdf"; add overwrite: true to replace an existing file',
  },
  outputDir: {
    replacement: 'outputFolder',
    how: 'a folder relative to the output folder set when the server was started (PDF_OUTPUT_DIR), e.g. "parts" or "." for the output folder itself',
  },
};

/** 宣言に無いキーの誤り文。0.34.0 までの引数なら、代わりの引数を名指す */
export function unrecognizedKeysMessage(
  keys: readonly string[],
  declared: readonly string[],
): string {
  return keys
    .map((key) => {
      const removed = REMOVED_ARGUMENTS[key];
      if (removed && declared.includes(removed.replacement)) {
        return `"${key}" was removed in 0.35.0 and is not accepted. Pass "${removed.replacement}" instead: ${removed.how}.`;
      }
      return `Unrecognized key: "${key}"`;
    })
    .join(', ');
}

function isOptional(field: ZodType): boolean {
  return field.safeParse(undefined).success;
}

// biome-ignore lint/suspicious/noExplicitAny: ツールごとに形が違う ZodObject をまとめて扱う
const cache = new WeakMap<ZodObject<any>, ZodObject<any>>();

/**
 * 内部のスキーマから公開のスキーマを作る。読むパスは相対パスも受け、`outputPath` は
 * `outputFile`＋`overwrite` に、`split_pdf` の `outputDir` は `outputFolder`＋`overwrite` に置き換える
 */
// biome-ignore lint/suspicious/noExplicitAny: 同上
export function toPublicSchema(schema: ZodObject<any>): ZodObject<any> {
  const cached = cache.get(schema);
  if (cached) return cached;
  const shape: Record<string, ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape as Record<string, ZodType>)) {
    if (key === 'outputPath') {
      shape.outputFile = zOutputFile;
      shape.overwrite = zOverwrite;
    } else if (key === 'outputDir') {
      shape.outputFolder = zOutputFolder;
      shape.overwrite = zOverwrite;
    } else if (key in PUBLIC_READ_FIELDS) {
      const pub = PUBLIC_READ_FIELDS[key] as ZodType;
      shape[key] = isOptional(field) ? pub.optional() : pub;
    } else {
      shape[key] = field;
    }
  }
  const declared = Object.keys(shape);
  const out = z
    .object(shape, {
      error: (issue) =>
        issue.code === 'unrecognized_keys'
          ? unrecognizedKeysMessage(issue.keys, declared)
          : undefined,
    })
    .strict();
  cache.set(schema, out);
  return out;
}

/**
 * 公開の引数を内部の引数に直す。読むパスを先に確かめ、次に書く場所を確かめる。
 * どちらも、ファイルを読む・フォルダーを作る・書くより前に断る
 */
export function toInternalArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  for (const key of READ_PATH_ARGUMENTS) {
    const value = out[key];
    if (typeof value === 'string') out[key] = resolveReadPath(key, value);
  }
  if (Array.isArray(out.inputPaths)) {
    out.inputPaths = out.inputPaths.map((v, i) =>
      typeof v === 'string' ? resolveReadPath(`inputPaths/${i}`, v) : v,
    );
  }

  const overwrite = out.overwrite === true;
  delete out.overwrite;
  if (typeof out.outputFile === 'string') {
    out.outputPath = resolveOutputFile('outputFile', out.outputFile, overwrite);
  }
  delete out.outputFile;
  if (typeof out.outputFolder === 'string') {
    const folder = out.outputFolder;
    const dir = resolveOutputFolder('outputFolder', folder);
    // split_pdf が書く名前（services/page-ops-cos.ts の splitPdf と同じ規則）を、書く前に確かめる
    const input = typeof out.inputPath === 'string' ? out.inputPath : '';
    const base =
      typeof out.prefix === 'string' ? out.prefix : `${basename(input, extname(input))}-part`;
    const parts = Array.isArray(out.ranges) ? out.ranges.length : 0;
    for (let i = 0; i < parts; i++) {
      const name = `${base}${i + 1}.pdf`;
      assertCanWrite('outputFolder', join(folder, name), join(dir, name), overwrite);
    }
    out.outputDir = dir;
  }
  delete out.outputFolder;
  return out;
}
