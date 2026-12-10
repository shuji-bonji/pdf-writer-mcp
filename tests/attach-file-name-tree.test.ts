/**
 * `attach_file` が、添付の名前の木（ISO 32000-2 §7.9.6。`/Names` の `/EmbeddedFiles`）を
 * 木の形にかかわらず読み書きする。
 *
 * 0.32.0 までは根の `/Names` しか読まず、根が `/Kids` の形の文書で、根に `/Names` を足していた
 * （R-7.9.6-6 に合わない木になり、元の添付が qpdf で名前から引けなくなる。成功を返していた）。
 *
 * 検体は `helpers/embedded-files.ts` が、このサーバーの書いた木を組み替えて作る。
 * 読み戻しは pdf-lib で行う。名前は描画しないので、日本語の名前でもフォントは要らない。
 */

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { PdfWriterError } from '../src/errors.js';
import { handleAttachFile } from '../src/tools/handlers.js';
import {
  namesIsIndirect,
  type ReadNode,
  type ReshapeEmbeddedFilesOptions,
  readEmbeddedFilesWithPdfLib,
  reshapeEmbeddedFiles,
} from './helpers/embedded-files.js';

let dir: string;
let payload: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'writer-attach-tree-'));
  payload = join(dir, 'payload.txt');
  writeFileSync(payload, 'payload');
});

const JAPANESE = '2026請求書.pdf';

async function blank(name: string): Promise<string> {
  const path = join(dir, name);
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  writeFileSync(path, await doc.save());
  return path;
}

/** `names` を順に添付した文書を書き、そのパスを返す */
async function withAttachments(name: string, names: string[]): Promise<string> {
  let current = await blank(`${name}-0.pdf`);
  for (const [index, attachment] of names.entries()) {
    const next = join(dir, `${name}-${index + 1}.pdf`);
    await handleAttachFile({
      inputPath: current,
      attachmentPath: payload,
      name: attachment,
      relationship: 'Data',
      outputPath: next,
    });
    current = next;
  }
  return current;
}

async function reshaped(
  source: string,
  name: string,
  options: ReshapeEmbeddedFilesOptions,
): Promise<string> {
  const path = join(dir, name);
  writeFileSync(path, await reshapeEmbeddedFiles(readFileSync(source), options));
  return path;
}

const tree = async (path: string): Promise<ReadNode> =>
  readEmbeddedFilesWithPdfLib(
    await PDFDocument.load(readFileSync(path), { updateMetadata: false }),
  );

const attach = (inputPath: string, name: string, outputPath: string) =>
  handleAttachFile({ inputPath, attachmentPath: payload, name, relationship: 'Data', outputPath });

async function refusal(run: Promise<unknown>): Promise<PdfWriterError> {
  try {
    await run;
  } catch (error) {
    if (error instanceof PdfWriterError) return error;
    throw error;
  }
  throw new Error('expected the call to be refused');
}

describe('SPEC-WRITER-ATTACH-FILE-001 添付の名前の木を、すでにある形のまま読んで 1 項目足す', () => {
  for (const shape of ['kids', 'kids-direct-root'] as const) {
    it(`SPEC-WRITER-ATTACH-FILE-001 根が Kids の形の文書に添付すると、元の添付が残り、根は Kids だけを持つ（${shape}）`, async () => {
      const input = await reshaped(
        await withAttachments(`001-${shape}`, ['invoice.xml']),
        `001-${shape}-in.pdf`,
        { shape },
      );
      expect(await tree(input)).toMatchObject({
        has: ['Kids'],
        kids: [{ names: ['invoice.xml'] }],
      });

      const outputPath = join(dir, `001-${shape}-out.pdf`);
      const result = await attach(input, 'zzz.xml', outputPath);

      const after = await tree(outputPath);
      expect(after.has).toEqual(['Kids']);
      expect(after.kids).toHaveLength(1);
      expect(after.kids[0]?.names).toEqual(['invoice.xml', 'zzz.xml']);
      expect(after.kids[0]?.limits).toEqual(['invoice.xml', 'zzz.xml']);
      expect(result.attachments).toEqual(['invoice.xml', 'zzz.xml']);
    });
  }

  it('SPEC-WRITER-ATTACH-FILE-001 Kids の形の葉の、最小の鍵より前に入る名前を足すと Limits の下限が直る', async () => {
    const input = await reshaped(
      await withAttachments('001-low', ['invoice.xml', 'manual.xml']),
      '001-low-in.pdf',
      { shape: 'kids' },
    );
    const outputPath = join(dir, '001-low-out.pdf');
    const result = await attach(input, 'aaa.xml', outputPath);
    const after = await tree(outputPath);
    expect(after.kids[0]?.names).toEqual(['aaa.xml', 'invoice.xml', 'manual.xml']);
    expect(after.kids[0]?.limits).toEqual(['aaa.xml', 'manual.xml']);
    expect(result.attachments).toEqual(['aaa.xml', 'invoice.xml', 'manual.xml']);
  });

  it('SPEC-WRITER-ATTACH-FILE-001 Names が間接オブジェクトで、根が直接の辞書の文書に添付すると、Names は間接のまま', async () => {
    const input = await reshaped(
      await withAttachments('001-indirect', ['invoice.xml']),
      '001-indirect-in.pdf',
      { indirectNames: true },
    );
    const load = async (path: string) =>
      PDFDocument.load(readFileSync(path), { updateMetadata: false });
    expect(namesIsIndirect(await load(input))).toBe(true);
    const outputPath = join(dir, '001-indirect-out.pdf');
    await attach(input, 'zzz.xml', outputPath);
    expect(namesIsIndirect(await load(outputPath))).toBe(true);
    expect((await tree(outputPath)).names).toEqual(['invoice.xml', 'zzz.xml']);
  });

  it('SPEC-WRITER-ATTACH-FILE-001 名前の木が無い文書に添付すると、根が Names だけの木ができる', async () => {
    const outputPath = join(dir, '001-new-out.pdf');
    const result = await attach(await blank('001-new.pdf'), 'a.txt', outputPath);
    expect(await tree(outputPath)).toEqual({ has: ['Names'], names: ['a.txt'], kids: [] });
    expect(result.attachments).toEqual(['a.txt']);
  });
});

describe('SPEC-WRITER-ATTACH-FILE-002 添付の名前は、テキスト文字列として解いた順に並べる', () => {
  it('SPEC-WRITER-ATTACH-FILE-002 符号化の違う名前を、解いた後の順に並べる', async () => {
    const output = await withAttachments('002-mixed', ['invoice.xml', JAPANESE]);
    expect((await tree(output)).names).toEqual([JAPANESE, 'invoice.xml']);
  });

  it('SPEC-WRITER-ATTACH-FILE-002 符号化の混ざった木に、さらに添付できる', async () => {
    const input = await withAttachments('002-more', ['invoice.xml', JAPANESE]);
    const outputPath = join(dir, '002-more-out.pdf');
    const result = await attach(input, 'aaa.xml', outputPath);
    expect((await tree(outputPath)).names).toEqual([JAPANESE, 'aaa.xml', 'invoice.xml']);
    expect(result.attachments).toEqual([JAPANESE, 'aaa.xml', 'invoice.xml']);
  });

  it('SPEC-WRITER-ATTACH-FILE-002 BMP の外の文字を含む名前を、符号位置の順に並べる', async () => {
    // U+FF21（全角 A）は U+1F600 より前。UTF-16 の符号単位の順（D83D < FF21）では逆になる
    const output = await withAttachments('002-astral', ['\u{1f600}.txt', 'Ａ.txt']);
    expect((await tree(output)).names).toEqual(['Ａ.txt', '\u{1f600}.txt']);
  });
});

describe('SPEC-WRITER-ATTACH-FILE-003 解いた結果が同じ名前の添付があれば断る', () => {
  it('SPEC-WRITER-ATTACH-FILE-003 Kids の形の木の葉にある名前と同じ名前を断る', async () => {
    const input = await reshaped(
      await withAttachments('003-kids', ['invoice.xml']),
      '003-kids-in.pdf',
      { shape: 'kids' },
    );
    const outputPath = join(dir, '003-kids-out.pdf');
    const error = await refusal(attach(input, 'invoice.xml', outputPath));
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-ATTACH-FILE-003 符号化だけが違う同じ名前を断る', async () => {
    const input = await reshaped(await withAttachments('003-enc', ['A']), '003-enc-in.pdf', {
      rekey: { index: 0, bytes: Uint8Array.from([0xfe, 0xff, 0x00, 0x41]) },
    });
    const outputPath = join(dir, '003-enc-out.pdf');
    const error = await refusal(attach(input, 'A', outputPath));
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(existsSync(outputPath)).toBe(false);
  });
});

describe('SPEC-WRITER-ATTACH-FILE-004 条文に合わない名前の木には足さない', () => {
  it('SPEC-WRITER-ATTACH-FILE-004 根が Kids と Names の両方を持つ木を断る', async () => {
    const input = await reshaped(
      await withAttachments('004-both', ['invoice.xml', 'zzz.xml']),
      '004-both-in.pdf',
      { shape: 'kids-and-names' },
    );
    expect((await tree(input)).has).toEqual(['Kids', 'Names']);
    const outputPath = join(dir, '004-both-out.pdf');
    const error = await refusal(attach(input, 'manual.xml', outputPath));
    expect(error.code).toBe('INVALID_PDF');
    expect(error.message).toMatch(/EmbeddedFiles/);
    expect(error.options.detail?.reason).toBe('NAME_TREE');
    expect(error.options.detail?.anomalies).toContain('kids-and-entries');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-ATTACH-FILE-004 解いた順で昇順でない木を断る', async () => {
    const input = await reshaped(
      await withAttachments('004-order', ['aaa.xml', 'zzz.xml']),
      '004-order-in.pdf',
      { shape: 'reversed' },
    );
    expect((await tree(input)).names).toEqual(['zzz.xml', 'aaa.xml']);
    const outputPath = join(dir, '004-order-out.pdf');
    const error = await refusal(attach(input, 'manual.xml', outputPath));
    expect(error.code).toBe('INVALID_PDF');
    expect(error.options.detail?.reason).toBe('NAME_TREE');
    expect(error.options.detail?.anomalies).toContain('keys-not-ascending');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-ATTACH-FILE-004 根が空の辞書の木には添付できる', async () => {
    const input = await reshaped(
      await withAttachments('004-empty', ['x.txt']),
      '004-empty-in.pdf',
      {
        shape: 'empty',
      },
    );
    const outputPath = join(dir, '004-empty-out.pdf');
    const result = await attach(input, 'a.txt', outputPath);
    expect(await tree(outputPath)).toEqual({ has: ['Names'], names: ['a.txt'], kids: [] });
    expect(result.attachments).toEqual(['a.txt']);
  });
});
