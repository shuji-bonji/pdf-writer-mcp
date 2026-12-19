/**
 * Info から XMP に移すとき Creator と Producer の値を取り違えない（#49・spec PR #74）
 *
 *   SPEC-WRITER-OUTPUT-VERSION-008:
 *   - Creator は値のまま xmp:CreatorTool に。無ければ xmp:CreatorTool を書かない
 *   - pdf:Producer は writer の名前。入力の Producer の値は warnings に書く
 *   - 対象: merge_pdfs（pdfVersion）・ensure_pdfa（-4）・set_metadata・ensure_tagged
 *   - 生成の 3 ツールは今までどおり両方に writer の名前を書く
 *
 * 描画は標準 14 書体（ASCII）なのでフォント無しの環境でも走る。
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PACKAGE_INFO } from '../src/config.js';
import { textString } from '../src/services/cos.js';
import { ensurePdfa } from '../src/services/edit-ensure-pdfa.js';
import { ensureTagged } from '../src/services/edit-ensure-tagged.js';
import { setMetadata } from '../src/services/edit-metadata.js';
import { openForEdit } from '../src/services/edit-open.js';
import { setInfoEntries } from '../src/services/info-dict.js';
import { saveOpened } from '../src/services/output-edited.js';
import { mergePdfs } from '../src/services/page-ops-cos.js';
import { handleCreateTextPdf } from '../src/tools/handlers.js';

const WRITER = `${PACKAGE_INFO.name}/${PACKAGE_INFO.version}`;
const CREATOR = 'Acme Word 10';
const PRODUCER = 'Acme PDF Exporter 2.1';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-info-xmp-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** PDF 1.7。Info に Title と、指定があれば Creator・Producer を持つ（XMP なし） */
async function makePdf17(name: string, info: { creator?: string; producer?: string }) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([200, 200]);
  doc.setTitle('T');
  if (info.creator !== undefined) doc.setCreator(info.creator);
  if (info.producer !== undefined) doc.setProducer(info.producer);
  const path = join(dir, name);
  await writeFile(path, await doc.save({ useObjectStreams: false }));
  return path;
}

/** create_text_pdf（2.0）の出力に、Info の Creator・Producer を足したもの */
async function makePdf20WithInfo(name: string, extra: Record<string, unknown> = {}) {
  const base = join(dir, `${name}.base.pdf`);
  await handleCreateTextPdf({
    text: 'body',
    title: 'T',
    pdfVersion: '2.0',
    outputPath: base,
    ...extra,
  });
  const opened = await openForEdit(base, {});
  await setInfoEntries(opened.editor, [
    ['Creator', textString(CREATOR)],
    ['Producer', textString(PRODUCER)],
  ]);
  const path = join(dir, name);
  await saveOpened(opened, { outputPath: path });
  return path;
}

/** 出力の最後の XMP パケット（writer は XMP を圧縮しない） */
async function xmpOf(path: string): Promise<string> {
  const text = (await readFile(path)).toString('latin1');
  const start = text.lastIndexOf('<x:xmpmeta');
  expect(start).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf('</x:xmpmeta>', start));
}

const creatorTool = (xmp: string) => /<xmp:CreatorTool>([^<]*)</.exec(xmp)?.[1];
const producer = (xmp: string) => /<pdf:Producer>([^<]*)</.exec(xmp)?.[1];

describe('SPEC-WRITER-OUTPUT-VERSION-008 Info から XMP に移すとき Creator と Producer の値を取り違えない', () => {
  it('SPEC-WRITER-OUTPUT-VERSION-008 Creator と Producer を持つ PDF 1.7 を 2.0 で結合する', async () => {
    const a = await makePdf17('acme.pdf', { creator: CREATOR, producer: PRODUCER });
    const b = await makePdf17('plain.pdf', {});
    const out = join(dir, 'merged.pdf');
    const result = await mergePdfs([a, b], { outputPath: out, pdfVersion: '2.0' });
    const xmp = await xmpOf(out);
    expect(creatorTool(xmp)).toBe(CREATOR);
    expect(producer(xmp)).toBe(WRITER);
    const warning = (result.warnings ?? []).find((w) => w.includes('converted to PDF 2.0'));
    expect(warning).toBeDefined();
    expect(warning).toContain(PRODUCER);
    // 移した項目と置き換えた項目を分けて書く
    expect(warning).toMatch(/Info entries Title, Creator were moved to XMP/);
    expect(warning).toMatch(/Producer .* was replaced/);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-008 Creator の無い入力', async () => {
    const a = await makePdf17('no-creator.pdf', {});
    const out = join(dir, 'merged-no-creator.pdf');
    await mergePdfs([a, a], { outputPath: out, pdfVersion: '2.0' });
    const xmp = await xmpOf(out);
    expect(xmp).not.toContain('xmp:CreatorTool');
    expect(producer(xmp)).toBe(WRITER);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-008 ensure_pdfa（pdfa-4）でも同じ', async () => {
    const out = join(dir, 'a4.pdf');
    const result = await ensurePdfa({
      inputPath: await makePdf17('a4-in.pdf', { creator: CREATOR, producer: PRODUCER }),
      outputPath: out,
      flavour: 'pdfa-4',
    });
    const xmp = await xmpOf(out);
    expect(creatorTool(xmp)).toBe(CREATOR);
    expect(producer(xmp)).toBe(WRITER);
    expect((result.warnings ?? []).some((w) => w.includes(PRODUCER))).toBe(true);

    const none = join(dir, 'a4-none.pdf');
    await ensurePdfa({
      inputPath: await makePdf17('a4-none-in.pdf', {}),
      outputPath: none,
      flavour: 'pdfa-4',
    });
    expect(await xmpOf(none)).not.toContain('xmp:CreatorTool');
  });

  it('SPEC-WRITER-OUTPUT-VERSION-008 set_metadata（PDF/UA-2 の入力は Info を XMP に移す）', async () => {
    const input = await makePdf20WithInfo('ua2.pdf', { tagged: true, lang: 'en' });
    const out = join(dir, 'ua2-meta.pdf');
    const result = await setMetadata({ inputPath: input, outputPath: out, author: 'Someone' });
    const xmp = await xmpOf(out);
    expect(creatorTool(xmp)).toBe(CREATOR);
    expect(producer(xmp)).toBe(WRITER);
    expect((result.warnings ?? []).some((w) => w.includes(PRODUCER))).toBe(true);

    // creator を渡したときはその値を書く
    const given = join(dir, 'ua2-meta-creator.pdf');
    await setMetadata({ inputPath: input, outputPath: given, creator: 'Given Tool 1' });
    expect(creatorTool(await xmpOf(given))).toBe('Given Tool 1');
  });

  it('SPEC-WRITER-OUTPUT-VERSION-008 ensure_tagged（PDF 2.0 の入力）でも同じ', async () => {
    const out = join(dir, 'tagged.pdf');
    const result = await ensureTagged({
      inputPath: await makePdf20WithInfo('untagged20.pdf'),
      outputPath: out,
      title: 'T',
      lang: 'en',
    });
    const xmp = await xmpOf(out);
    expect(creatorTool(xmp)).toBe(CREATOR);
    expect(producer(xmp)).toBe(WRITER);
    expect((result.warnings ?? []).some((w) => w.includes(PRODUCER))).toBe(true);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-008 生成の 3 ツールは今までどおり両方に writer の名前を書く', async () => {
    const out = join(dir, 'created20.pdf');
    await handleCreateTextPdf({ text: 'body', title: 'T', pdfVersion: '2.0', outputPath: out });
    const xmp = await xmpOf(out);
    expect(creatorTool(xmp)).toBe(WRITER);
    expect(producer(xmp)).toBe(WRITER);
  });
});
