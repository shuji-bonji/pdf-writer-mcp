/**
 * set_metadata は、属性の形で書かれた宣言（`pdfaid:part="3"`）も運ぶ
 *
 * 0.43.0 まで、既存の XMP から宣言を読む正規表現は要素の形（`<pdfaid:part>3</pdfaid:part>`）だけを
 * 見ていた。XMP は同じ値を `rdf:Description` の属性でも書け、pyHanko は署名のときにパケットを
 * その形へ書き直す。そういう文書に set_metadata を掛けると、`pdfaid`・`pdfuaid` が出力から消え、
 * warnings は「渡さなかった値はそのまま運んだ」と書いていた（2026-12-25 の試用。veraPDF は
 * PDF/UA-1 の 5-1 と PDF/A-3b の 6.6.4-1 を新しく挙げた）。
 *
 * ページを描かないのでフォント無しの環境でも走る。
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeOutput } from '../src/services/output-declares.js';
import { handleSetMetadata } from '../src/tools/handlers.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-attr-decl-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** pyHanko 0.38.2 が署名のときに書き直した形（宣言と日付が 1 つの rdf:Description の属性） */
function attributeFormXmp(declarations: string): string {
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="pyHanko 0.38.2"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" rdf:about="" ${declarations} xmp:CreateDate="2026-12-24T21:59:28Z" pdf:Producer="pyHanko 0.38.2"><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Alt><rdf:li xml:lang="x-default">Before</rdf:li></rdf:Alt></dc:title></rdf:Description>
</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

async function pdfWithXmp(name: string, xmp: string): Promise<string> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([200, 200]);
  doc.setTitle('Before');
  const stream = doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
  const path = join(dir, name);
  await writeFile(path, await doc.save({ useObjectStreams: false }));
  return path;
}

describe('set_metadata keeps declarations written as attributes', () => {
  it('pdfaid:part / conformance and pdfuaid:part written as attributes are still declared after a retitle', async () => {
    const input = await pdfWithXmp(
      'attr.pdf',
      attributeFormXmp('pdfaid:part="3" pdfaid:conformance="B" pdfuaid:part="1"'),
    );
    expect((await describeOutput(await readFile(input))).declares).toEqual({
      pdfa: '3b',
      pdfua: 1,
    });

    const output = join(dir, 'attr.out.pdf');
    await handleSetMetadata({ inputPath: input, title: 'After', outputPath: output });
    const bytes = await readFile(output);
    expect((await describeOutput(bytes)).declares).toEqual({ pdfa: '3b', pdfua: 1 });
    const text = bytes.toString('latin1');
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('<pdfaid:conformance>B</pdfaid:conformance>');
    expect(text).toContain('<pdfuaid:part>1</pdfuaid:part>');
    expect(text).toContain('After');
    expect(text).toContain('<xmp:CreateDate>2026-12-24T21:59:28Z</xmp:CreateDate>');
  });

  it('the same holds for an incremental update (preserveSignatures: true)', async () => {
    const input = await pdfWithXmp(
      'attr-inc.pdf',
      attributeFormXmp('pdfaid:part="4" pdfaid:rev="2020" pdfuaid:part="2" pdfuaid:rev="2024"'),
    );
    const output = join(dir, 'attr-inc.out.pdf');
    await handleSetMetadata({
      inputPath: input,
      title: 'After',
      preserveSignatures: true,
      outputPath: output,
    });
    const bytes = await readFile(output);
    expect((await describeOutput(bytes)).declares).toEqual({ pdfa: '4', pdfua: 2 });
    const tail = bytes.toString('latin1').slice((await readFile(input)).length);
    expect(tail).toContain('<pdfaid:rev>2020</pdfaid:rev>');
    expect(tail).toContain('<pdfuaid:rev>2024</pdfuaid:rev>');
  });
});
