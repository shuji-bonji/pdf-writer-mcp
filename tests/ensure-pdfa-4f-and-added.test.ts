/**
 * ensure_pdfa の pdfa-4f の添付なしと、addedRequirements の重複（#48・spec PR #72）
 *
 *   - SPEC-WRITER-ENSURE-PDFA-005: 添付の無い入力に pdfa-4f → declarationRisks に NO_EMBEDDED_FILE
 *   - SPEC-WRITER-ENSURE-PDFA-006: addedRequirements には足したものだけを挙げる
 *
 * 生成は標準 14 書体（ASCII）で行うので、フォント無しの環境でも走る。
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachFileToPdf } from '../src/services/edit-attach.js';
import { ensurePdfa } from '../src/services/edit-ensure-pdfa.js';
import { handleCreateTextPdf } from '../src/tools/handlers.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-pdfa4f-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function makePdf(name: string, pdfVersion?: '2.0'): Promise<string> {
  const path = join(dir, name);
  await handleCreateTextPdf({
    text: 'invoice body',
    title: 'Invoice',
    ...(pdfVersion ? { pdfVersion } : {}),
    outputPath: path,
  });
  return path;
}

const codes = (r: { declarationRisks?: Array<{ code: string }> }) =>
  (r.declarationRisks ?? []).map((risk) => risk.code);

describe('SPEC-WRITER-ENSURE-PDFA-005 添付の無い入力への pdfa-4f を declarationRisks で知らせる', () => {
  it('SPEC-WRITER-ENSURE-PDFA-005 添付の無い文書に pdfa-4f', async () => {
    const input = await makePdf('no-attach.pdf', '2.0');
    const result = await ensurePdfa({
      inputPath: input,
      outputPath: join(dir, 'no-attach-4f.pdf'),
      flavour: 'pdfa-4f',
    });
    expect(result.flavour).toBe('4f');
    const risk = (result.declarationRisks ?? []).find((r) => r.code === 'NO_EMBEDDED_FILE');
    expect(risk).toBeDefined();
    expect(risk?.measuredRuleId).toBe('ISO 19005-4:2020 6.9-5');
    expect(risk?.detail).toContain('pdfa-4');
    expect(risk?.detail).toContain('attach_file');
    expect((result.warnings ?? []).some((w) => w.includes('6.9-5'))).toBe(true);
  });

  it('SPEC-WRITER-ENSURE-PDFA-005 添付のある文書に pdfa-4f', async () => {
    const input = await makePdf('attach-in.pdf', '2.0');
    const data = join(dir, 'data.csv');
    await writeFile(data, 'no,amount\n1,1000\n', 'utf8');
    const attached = join(dir, 'attached.pdf');
    await attachFileToPdf({
      inputPath: input,
      attachmentPath: data,
      relationship: 'Data',
      outputPath: attached,
    });
    const result = await ensurePdfa({
      inputPath: attached,
      outputPath: join(dir, 'attached-4f.pdf'),
      flavour: 'pdfa-4f',
    });
    expect(codes(result)).not.toContain('NO_EMBEDDED_FILE');
  });

  it('SPEC-WRITER-ENSURE-PDFA-005 添付の無い文書に pdfa-4', async () => {
    const input = await makePdf('no-attach-4.pdf', '2.0');
    const four = await ensurePdfa({
      inputPath: input,
      outputPath: join(dir, 'no-attach-4-out.pdf'),
      flavour: 'pdfa-4',
    });
    expect(codes(four)).not.toContain('NO_EMBEDDED_FILE');
    const three = await ensurePdfa({
      inputPath: await makePdf('no-attach-3b.pdf'),
      outputPath: join(dir, 'no-attach-3b-out.pdf'),
    });
    expect(codes(three)).not.toContain('NO_EMBEDDED_FILE');
  });
});

describe('SPEC-WRITER-ENSURE-PDFA-006 addedRequirements には足したものだけを挙げる', () => {
  it('SPEC-WRITER-ENSURE-PDFA-006 同じ flavour を 2 回かける', async () => {
    const input = await makePdf('twice.pdf', '2.0');
    const first = join(dir, 'twice-1.pdf');
    const once = await ensurePdfa({ inputPath: input, outputPath: first, flavour: 'pdfa-4' });
    // 1 回目は足している（前提の確認）
    expect(once.addedRequirements).toContain('XMP pdfaid (part 4, rev 2020)');
    expect(once.addedRequirements.some((a) => a.startsWith('removed the Info dictionary'))).toBe(
      true,
    );

    const again = await ensurePdfa({
      inputPath: first,
      outputPath: join(dir, 'twice-2.pdf'),
      flavour: 'pdfa-4',
    });
    expect(again.previousDeclaration).toEqual({ part: 4, conformance: null });
    expect(again.addedRequirements.some((a) => a.startsWith('XMP pdfaid'))).toBe(false);
    expect(again.addedRequirements.some((a) => a.includes('Info dictionary'))).toBe(false);
  });

  it('SPEC-WRITER-ENSURE-PDFA-006 同じ pdfa-3b を 2 回かける', async () => {
    const first = join(dir, 'twice-3b-1.pdf');
    await ensurePdfa({ inputPath: await makePdf('twice-3b.pdf'), outputPath: first });
    const again = await ensurePdfa({ inputPath: first, outputPath: join(dir, 'twice-3b-2.pdf') });
    expect(again.addedRequirements.some((a) => a.startsWith('XMP pdfaid'))).toBe(false);
  });

  it('SPEC-WRITER-ENSURE-PDFA-006 宣言を書き換える', async () => {
    const first = join(dir, 'rewrite-3b.pdf');
    await ensurePdfa({ inputPath: await makePdf('rewrite.pdf'), outputPath: first });
    const changed = await ensurePdfa({
      inputPath: first,
      outputPath: join(dir, 'rewrite-4.pdf'),
      flavour: 'pdfa-4',
    });
    expect(changed.previousDeclaration).toEqual({ part: 3, conformance: 'B' });
    expect(changed.addedRequirements).toContain('XMP pdfaid (part 4, rev 2020)');
  });

  it('SPEC-WRITER-ENSURE-PDFA-006 pdfa-4f の宣言を pdfa-4 に書き換える（conformance が外れる）', async () => {
    const first = join(dir, 'rewrite-4f.pdf');
    await ensurePdfa({
      inputPath: await makePdf('rewrite-f.pdf', '2.0'),
      outputPath: first,
      flavour: 'pdfa-4f',
    });
    const changed = await ensurePdfa({
      inputPath: first,
      outputPath: join(dir, 'rewrite-f-4.pdf'),
      flavour: 'pdfa-4',
    });
    expect(changed.previousDeclaration).toEqual({ part: 4, conformance: 'F' });
    expect(changed.addedRequirements).toContain('XMP pdfaid (part 4, rev 2020)');
  });
});
