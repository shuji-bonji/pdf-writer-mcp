/**
 * 増分更新を範囲ごとに読んで書く（openspec/changes/range-read-incremental。pdf-agent-stack#74）。
 *
 * - SPEC-WRITER-INCREMENTAL-UPDATE-001〜004
 * - SPEC-WRITER-COMMON-ERRORS-017
 *
 * 0.38.0 の書き方（入力の全体を読み、`appendUpdate` で全体を返す）は、今も base64 で返す道
 * （004）に残っている。001・003 の「0.38.0 と同じ」は、その道の出力と比べる。0.38.0 の
 * 公開版そのものとの比較は record.md に書いた。
 */

import { existsSync, readdirSync } from 'node:fs';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PdfDocumentEditor } from 'normativepdf';
import { PDFDocument, PDFHexString } from 'pdf-lib';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PdfWriterError } from '../src/errors.js';
import { addAnnotation } from '../src/services/edit-annotation.js';
import { attachFileToPdf } from '../src/services/edit-attach.js';
import { addBookmarks } from '../src/services/edit-bookmarks.js';
import { setMetadata } from '../src/services/edit-metadata.js';
import { stampPageNumbers } from '../src/services/edit-stamp.js';
import { FileByteSource } from '../src/services/file-byte-source.js';
import type { EditResult } from '../src/types/index.js';
import { withSignatureField } from './helpers/signature-field.js';

let dir: string;
const savedEpoch = process.env.SOURCE_DATE_EPOCH;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'writer-range-read-'));
  // 日時を固定する（同じ編集を 2 つの道で書いて比べるため）
  process.env.SOURCE_DATE_EPOCH = '1766000000';
});

afterAll(async () => {
  if (savedEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
  else process.env.SOURCE_DATE_EPOCH = savedEpoch;
  await rm(dir, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** 署名フィールドを持つ 1 ページの文書。`padding` バイトのどこからも参照されないストリームを持たせる */
async function signedPdf(
  name: string,
  opts: { objectStreams?: boolean; padding?: number; id?: boolean } = {},
): Promise<{ path: string; bytes: Uint8Array }> {
  const doc = await PDFDocument.create();
  doc.addPage([400, 300]);
  if (opts.padding) {
    doc.context.register(doc.context.stream(new Uint8Array(opts.padding).fill(0x41)));
  }
  if (opts.id) {
    const id = PDFHexString.of('00112233445566778899AABBCCDDEEFF');
    doc.context.trailerInfo.ID = doc.context.obj([id, id]);
  }
  const saved = await doc.save({ useObjectStreams: opts.objectStreams === true });
  const bytes = await withSignatureField(saved);
  const path = join(dir, name);
  await writeFile(path, bytes);
  return { path, bytes };
}

/** 入力の読み口の読みを記録する（SPEC-WRITER-INCREMENTAL-UPDATE-001） */
function recordReads(path: string) {
  const sources = new Set<FileByteSource>();
  const original = FileByteSource.prototype.read;
  vi.spyOn(FileByteSource.prototype, 'read').mockImplementation(function (
    this: FileByteSource,
    start: number,
    end: number,
  ) {
    if (this.path === path) sources.add(this);
    return original.call(this, start, end);
  });
  return sources;
}

type Edit = (inputPath: string, extra: Record<string, unknown>) => Promise<EditResult>;

const EDITS: Record<string, Edit> = {
  set_metadata: (inputPath, extra) =>
    setMetadata({ inputPath, title: 'Updated', preserveSignatures: true, ...extra }),
  add_annotation: (inputPath, extra) =>
    addAnnotation({
      inputPath,
      page: 1,
      type: 'text',
      rect: { x1: 10, y1: 10, x2: 40, y2: 40 },
      contents: 'note',
      preserveSignatures: true,
      ...extra,
    }) as Promise<EditResult>,
  add_bookmarks: (inputPath, extra) =>
    addBookmarks({
      inputPath,
      bookmarks: [{ title: 'Chapter 1', page: 1 }],
      preserveSignatures: true,
      ...extra,
    }),
};

describe('SPEC-WRITER-INCREMENTAL-UPDATE-001 preserveSignatures の編集は入力の全体を 1 つのバイト列として持たない', () => {
  it('SPEC-WRITER-INCREMENTAL-UPDATE-001 大きな入力の全体を読まない', async () => {
    const { path, bytes } = await signedPdf('large.pdf', { padding: 8 * 1024 * 1024 });
    const sources = recordReads(path);
    const outputPath = join(dir, 'large-out.pdf');
    const result = await EDITS.set_metadata(path, { outputPath });
    expect(result.incremental).toBe(true);
    expect(result.path).toBe(outputPath);

    expect(sources.size).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source.reading.largestRead).toBeLessThanOrEqual(65_536);
      expect(source.reading.bytes).toBeLessThan(bytes.length / 2);
    }
    const out = await readFile(outputPath);
    expect(Buffer.compare(out.subarray(0, bytes.length), Buffer.from(bytes))).toBe(0);
  });

  for (const objectStreams of [false, true]) {
    const form = objectStreams ? '相互参照ストリーム' : '古典の相互参照表';
    it(`SPEC-WRITER-INCREMENTAL-UPDATE-001 出力は 0.38.0 と同じバイト列（${form}）`, async () => {
      const { path, bytes } = await signedPdf(`same-${objectStreams}.pdf`, { objectStreams });
      for (const [tool, edit] of Object.entries(EDITS)) {
        const outputPath = join(dir, `same-${objectStreams}-${tool}.pdf`);
        await edit(path, { outputPath });
        const ranged = await readFile(outputPath);
        // 0.38.0 の書き方: 全体を読んで appendUpdate の結果を base64 で返す道（004）
        const whole = Buffer.from((await edit(path, {})).base64 as string, 'base64');
        expect(Buffer.compare(ranged, whole), tool).toBe(0);
        expect(Buffer.compare(ranged.subarray(0, bytes.length), Buffer.from(bytes)), tool).toBe(0);
      }
    });
  }
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-002 増分更新の出力は一時ファイルに書いてから置く', () => {
  it('SPEC-WRITER-INCREMENTAL-UPDATE-002 入力と同じパスに書ける', async () => {
    const { path, bytes } = await signedPdf('in-place.pdf');
    const result = await EDITS.set_metadata(path, { outputPath: path });
    expect(result.incremental).toBe(true);
    const out = await readFile(path);
    expect(out.length).toBeGreaterThan(bytes.length);
    expect(Buffer.compare(out.subarray(0, bytes.length), Buffer.from(bytes))).toBe(0);
    expect(out.subarray(bytes.length).toString('latin1')).toMatch(/startxref\s+\d+\s+%%EOF\s*$/);
  });

  it('SPEC-WRITER-INCREMENTAL-UPDATE-002 失敗したときは出力のパスのファイルが元のまま', async () => {
    const { path } = await signedPdf('fail-in.pdf');
    const sub = join(dir, 'fail-out');
    await rm(sub, { recursive: true, force: true });
    const { mkdir } = await import('node:fs/promises');
    await mkdir(sub);
    const outputPath = join(sub, 'existing.pdf');
    const before = Buffer.from('%PDF-1.7\n% the file that was here before\n', 'latin1');
    await writeFile(outputPath, before);

    // 追記分を作る段で失敗させる
    vi.spyOn(PdfDocumentEditor.prototype, 'appendUpdateSection').mockRejectedValue(
      new Error('simulated failure'),
    );
    await expect(EDITS.set_metadata(path, { outputPath })).rejects.toBeInstanceOf(PdfWriterError);
    expect(Buffer.compare(await readFile(outputPath), before)).toBe(0);
    expect(readdirSync(sub)).toEqual(['existing.pdf']);
  });
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-003 /ID の第 2 要素のダイジェストは塊ごとに計算する', () => {
  it('SPEC-WRITER-INCREMENTAL-UPDATE-003 /ID の第 2 要素は 0.38.0 と同じ', async () => {
    // 塊の境目をまたぐ大きさにする
    const { path } = await signedPdf('id.pdf', { id: true, padding: 200_000 });
    const outputPath = join(dir, 'id-out.pdf');
    await EDITS.set_metadata(path, { outputPath });
    const ranged = await readFile(outputPath);
    const whole = Buffer.from((await EDITS.set_metadata(path, {})).base64 as string, 'base64');
    const lastId = (b: Buffer) => {
      const text = b.toString('latin1');
      const all = [...text.matchAll(/\/ID\s*\[\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\]/g)];
      return all.at(-1)?.slice(1, 3);
    };
    const [first, second] = lastId(ranged) ?? [];
    expect(first?.toUpperCase()).toBe('00112233445566778899AABBCCDDEEFF');
    expect(second).not.toBe(first);
    expect(lastId(ranged)).toEqual(lastId(whole));
  });
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-004 base64 で返すときは出力の全体を持つ', () => {
  it('SPEC-WRITER-INCREMENTAL-UPDATE-004 base64 とファイルが同じ', async () => {
    const { path } = await signedPdf('b64.pdf');
    const outputPath = join(dir, 'b64-out.pdf');
    const result = await EDITS.set_metadata(path, { outputPath, returnBase64: true });
    const decoded = Buffer.from(result.base64 as string, 'base64');
    expect(Buffer.compare(decoded, await readFile(outputPath))).toBe(0);
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-017 読んでいるあいだに入力が変わったら FILE_CHANGED で断る', () => {
  it('SPEC-WRITER-COMMON-ERRORS-017 編集のあいだに入力が書き換えられた', async () => {
    const { path } = await signedPdf('changed.pdf');
    const outputPath = join(dir, 'changed-out.pdf');
    const original = PdfDocumentEditor.prototype.appendUpdateSection;
    vi.spyOn(PdfDocumentEditor.prototype, 'appendUpdateSection').mockImplementation(async function (
      this: PdfDocumentEditor,
      options,
    ) {
      const section = await original.call(this, options);
      // 追記分を作った後、複製の前に入力の後ろにバイトを足す
      await appendFile(path, '\n% appended by someone else\n');
      return section;
    });
    const error = await EDITS.set_metadata(path, { outputPath }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfWriterError);
    const e = error as PdfWriterError;
    expect(e.code).toBe('INVALID_ARGUMENT');
    expect(e.options.detail?.reason).toBe('FILE_CHANGED');
    expect(e.options.detail?.path).toBe(path);
    expect(existsSync(outputPath)).toBe(false);
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('SPEC-WRITER-COMMON-ERRORS-017 入力が変わらなければ断らない', async () => {
    const { path } = await signedPdf('unchanged.pdf');
    const result = await EDITS.set_metadata(path, { outputPath: join(dir, 'unchanged-out.pdf') });
    expect(result.incremental).toBe(true);
  });
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-005 範囲ごとに読む 4 ツールの増分更新は、大きさの上限で断らない', () => {
  const savedLimit = process.env.PDF_WRITER_MAX_FILE_SIZE_MB;
  const withLimit = async <T>(mb: string | undefined, run: () => Promise<T>): Promise<T> => {
    if (mb === undefined) delete process.env.PDF_WRITER_MAX_FILE_SIZE_MB;
    else process.env.PDF_WRITER_MAX_FILE_SIZE_MB = mb;
    try {
      return await run();
    } finally {
      if (savedLimit === undefined) delete process.env.PDF_WRITER_MAX_FILE_SIZE_MB;
      else process.env.PDF_WRITER_MAX_FILE_SIZE_MB = savedLimit;
    }
  };

  /** 005 の対象の 4 ツール */
  const FOUR: Record<string, Edit> = {
    ...EDITS,
    attach_file: async (inputPath, extra) => {
      const attachmentPath = join(dir, 'note.txt');
      await writeFile(attachmentPath, 'hello attachment');
      return attachFileToPdf({
        inputPath,
        attachmentPath,
        preserveSignatures: true,
        ...extra,
      }) as Promise<EditResult>;
    },
  };

  it('SPEC-WRITER-INCREMENTAL-UPDATE-005 上限を超える署名付きの PDF に増分更新を足す', async () => {
    const { path, bytes } = await signedPdf('over-limit.pdf', { padding: 1536 * 1024 });
    expect(bytes.length).toBeGreaterThan(1024 * 1024);
    expect(Object.keys(FOUR).sort()).toEqual([
      'add_annotation',
      'add_bookmarks',
      'attach_file',
      'set_metadata',
    ]);
    for (const [tool, edit] of Object.entries(FOUR)) {
      const outputPath = join(dir, `over-limit-${tool}-out.pdf`);
      const result = await withLimit('1', () => edit(path, { outputPath }));
      expect(result.incremental, tool).toBe(true);
      // 上限を上げて同じ引数で書いた出力と同じ
      const raisedPath = join(dir, `over-limit-${tool}-raised.pdf`);
      await withLimit('10', () => edit(path, { outputPath: raisedPath }));
      expect(Buffer.compare(await readFile(outputPath), await readFile(raisedPath)), tool).toBe(0);
    }
  });

  it('SPEC-WRITER-INCREMENTAL-UPDATE-005 対象外のツールは上限で断る', async () => {
    const { path } = await signedPdf('over-limit-stamp.pdf', { padding: 1536 * 1024 });
    const outputPath = join(dir, 'over-limit-stamp-out.pdf');
    await expect(
      withLimit('1', () =>
        stampPageNumbers({ inputPath: path, outputPath, preserveSignatures: true }),
      ),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-INCREMENTAL-UPDATE-005 base64 で返すときは上限で断る', async () => {
    const { path } = await signedPdf('over-limit-b64.pdf', { padding: 1536 * 1024 });
    const outputPath = join(dir, 'over-limit-b64-out.pdf');
    await expect(
      withLimit('1', () => EDITS.set_metadata(path, { outputPath, returnBase64: true })),
    ).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
      options: { detail: { limitBytes: 1048576 } },
    });
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-INCREMENTAL-UPDATE-005 鎖が切れた文書は回復読みの前に上限で断る', async () => {
    const { bytes } = await signedPdf('over-limit-chain-base.pdf', { padding: 1536 * 1024 });
    // 最後の節を /Prev 0 で足して鎖を切る（最新の節はオブジェクト 100 しか載せない）
    const head = Buffer.from(bytes);
    const root = [...head.toString('latin1').matchAll(/\/Root (\d+ \d+ R)/g)].at(-1)?.[1];
    let tail = '100 0 obj\n<< /Type /Nothing >>\nendobj\n';
    const objOffset = head.length;
    const xrefOffset = head.length + tail.length;
    const entry = (offset: number, gen: number, type: string) =>
      `${String(offset).padStart(10, '0')} ${String(gen).padStart(5, '0')} ${type} \n`;
    tail +=
      `xref\n0 1\n${entry(0, 65535, 'f')}100 1\n${entry(objOffset, 0, 'n')}` +
      `trailer\n<< /Size 101 /Root ${root} /Prev 0 >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`;
    const path = join(dir, 'over-limit-chain.pdf');
    await writeFile(path, Buffer.concat([head, Buffer.from(tail, 'latin1')]));
    const outputPath = join(dir, 'over-limit-chain-out.pdf');
    const sources = recordReads(path);
    await expect(
      withLimit('1', () => EDITS.set_metadata(path, { outputPath })),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(existsSync(outputPath)).toBe(false);
    // 全体を読む前に断っている
    for (const source of sources) expect(source.reading.largestRead).toBeLessThanOrEqual(65_536);
  });
});
