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
function attributeFormXmp(declarations: string, extra = ''): string {
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="pyHanko 0.38.2"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" rdf:about="" ${declarations} xmp:CreateDate="2026-12-24T21:59:28Z" pdf:Producer="pyHanko 0.38.2"><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Alt><rdf:li xml:lang="x-default">Before</rdf:li></rdf:Alt></dc:title>${extra}</rdf:Description>
</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

/** pyHanko が書き直した pdfuaid の拡張スキーマの記述。名前空間は `rdf:resource` 属性にある */
const RESOURCE_FORM_SCHEMA =
  '<pdfaExtension:schemas xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"><rdf:Bag><rdf:li>' +
  '<rdf:Description xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" pdfaSchema:schema="PDF/UA Universal Accessibility Schema" pdfaSchema:prefix="pdfuaid">' +
  '<pdfaSchema:namespaceURI rdf:resource="http://www.aiim.org/pdfua/ns/id/"/>' +
  '<pdfaSchema:property><rdf:Seq><rdf:li><rdf:Description xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#" pdfaProperty:name="part" pdfaProperty:valueType="Integer" pdfaProperty:category="internal" pdfaProperty:description="Indicates, which part of ISO 14289 standard is followed"/></rdf:li></rdf:Seq></pdfaSchema:property>' +
  '</rdf:Description></rdf:li></rdf:Bag></pdfaExtension:schemas>';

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

  // XMP は 1 つの対象に同じプロパティを 2 回書けない。pdfuaid の拡張スキーマは writer が自分で書くので、
  // 元の記述まで運ぶと `pdfaExtension:schemas` が 2 つになり、veraPDF はパケット全体を読めなくなる
  // （PDF/A-3b の 6.6.2.1-4・6.6.2.1-5・6.6.4-1、PDF/UA-1 の 5-1・7.1-9 が一度に出た）
  it('the pdfuaid extension schema is written once when the input names its namespace in rdf:resource', async () => {
    const input = await pdfWithXmp(
      'attr-schema.pdf',
      attributeFormXmp(
        'pdfaid:part="3" pdfaid:conformance="B" pdfuaid:part="1"',
        RESOURCE_FORM_SCHEMA,
      ),
    );
    const output = join(dir, 'attr-schema.out.pdf');
    await handleSetMetadata({
      inputPath: input,
      title: 'After',
      preserveSignatures: true,
      outputPath: output,
    });
    const bytes = await readFile(output);
    const tail = bytes.toString('latin1').slice((await readFile(input)).length);
    expect(tail.split('<pdfaExtension:schemas>').length - 1).toBe(1);
    expect(tail).not.toContain('rdf:resource="http://www.aiim.org/pdfua/ns/id/"');
  });
});
