/**
 * ensure_tagged は入力の PDF/A の宣言を残す（#47・SPEC-WRITER-ENSURE-TAGGED-005）。
 *
 * 0.37.1 は、PDF/A-4 を宣言した文書に ensure_tagged をかけると、出力の XMP から
 * pdfaid:part・pdfaid:rev を落としていた。XMP を pdfuaid と dc:title から作り直していたため。
 * 応答の output.declares は { pdfua: 2 } と正しく読むが、宣言を外したことはどこにも書かなかった。
 * 逆の順（PDF/UA の文書に ensure_pdfa）では pdfuaid が残る。
 *
 * ツールは buildServer() の実物を InMemoryTransport 越しに呼ぶ。フォントは要らない（本文は ASCII）。
 */

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import { asPublic } from './helpers/public-args.js';

let client: Client;
let dir: string;

// biome-ignore lint/suspicious/noExplicitAny: 応答の形そのものを検査する
type Body = any;

async function call(name: string, args: Record<string, unknown>): Promise<Body> {
  const result = (await client.callTool({ name, arguments: asPublic(args) })) as {
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
  };
  const text = result.content.find((c) => c.type === 'text')?.text ?? '';
  expect(result.isError, text).not.toBe(true);
  return JSON.parse(text);
}

/** 出力の XMP（非圧縮で書かれる）をバイト列から取り出す */
function xmpOf(path: string): string {
  const text = readFileSync(path).toString('latin1');
  const packets = [...text.matchAll(/<\?xpacket begin[\s\S]*?<\?xpacket end[^>]*>/g)];
  return packets.at(-1)?.[0] ?? '';
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'writer-ensure-tagged-pdfaid-'));
  const server = buildServer();
  client = new Client({ name: 'ensure-tagged-pdfaid-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterAll(async () => {
  await client?.close();
});

describe('SPEC-WRITER-ENSURE-TAGGED-005 入力の PDF/A の宣言を出力に残す', () => {
  it('SPEC-WRITER-ENSURE-TAGGED-005 PDF/A-4 の文書をタグ付けしても PDF/A-4 の宣言が残る', async () => {
    const text = join(dir, 'a4-text.pdf');
    const pdfa = join(dir, 'a4.pdf');
    const tagged = join(dir, 'a4-tagged.pdf');
    await call('create_text_pdf', { text: 'body', pdfVersion: '2.0', outputPath: text });
    await call('ensure_pdfa', { inputPath: text, flavour: 'pdfa-4', outputPath: pdfa });

    const body = await call('ensure_tagged', { inputPath: pdfa, title: 'T', outputPath: tagged });

    const xmp = xmpOf(tagged);
    expect(xmp).toMatch(/<pdfaid:part>4<\/pdfaid:part>/);
    expect(xmp).toMatch(/<pdfaid:rev>2020<\/pdfaid:rev>/);
    expect(xmp).not.toMatch(/pdfaid:conformance/);
    expect(xmp).toMatch(/<pdfuaid:part>2<\/pdfuaid:part>/);
    expect(body.output.declares).toEqual({ pdfa: '4', pdfua: 2 });
  });

  it('SPEC-WRITER-ENSURE-TAGGED-005 PDF/A-2b の文書をタグ付けしても PDF/A-2b の宣言が残る', async () => {
    const text = join(dir, 'a2-text.pdf');
    const pdfa = join(dir, 'a2b.pdf');
    const tagged = join(dir, 'a2b-tagged.pdf');
    const a3b = join(dir, 'a3b.pdf');
    await call('create_text_pdf', { text: 'body', outputPath: text });
    // ensure_pdfa が書けるのは 3b・4・4f。PDF/A-2b の宣言は、3b の XMP の part を
    // 同じ長さの 2 に置き換えて作る（XMP は非圧縮なので、相互参照の位置はずれない）
    await call('ensure_pdfa', { inputPath: text, flavour: 'pdfa-3b', outputPath: a3b });
    const bytes = readFileSync(a3b).toString('latin1');
    expect(bytes).toContain('<pdfaid:part>3</pdfaid:part>');
    writeFileSync(
      pdfa,
      Buffer.from(
        bytes.replace('<pdfaid:part>3</pdfaid:part>', '<pdfaid:part>2</pdfaid:part>'),
        'latin1',
      ),
    );

    const body = await call('ensure_tagged', { inputPath: pdfa, title: 'T', outputPath: tagged });

    const xmp = xmpOf(tagged);
    expect(xmp).toMatch(/<pdfaid:part>2<\/pdfaid:part>/);
    expect(xmp).toMatch(/<pdfaid:conformance>B<\/pdfaid:conformance>/);
    expect(xmp).toMatch(/<pdfuaid:part>1<\/pdfuaid:part>/);
    expect(body.output.declares).toEqual({ pdfa: '2b', pdfua: 1 });
  });

  it('SPEC-WRITER-ENSURE-TAGGED-005 属性の形で書かれた宣言と pdfaid:amd も値を変えずに残す', async () => {
    // ほかの書き手は pdfaid を rdf:Description の属性で書くことがある（XMP の省略形）
    const input = join(dir, 'attr.pdf');
    const tagged = join(dir, 'attr-tagged.pdf');
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const packet =
      '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" ' +
      'pdfaid:part="1" pdfaid:conformance="B" pdfaid:amd="2005"/>' +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
    const stream = doc.context.stream(packet, { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
    writeFileSync(input, await doc.save({ useObjectStreams: false }));

    await call('ensure_tagged', { inputPath: input, title: 'T', outputPath: tagged });

    const xmp = xmpOf(tagged);
    expect(xmp).toMatch(/<pdfaid:part>1<\/pdfaid:part>/);
    expect(xmp).toMatch(/<pdfaid:conformance>B<\/pdfaid:conformance>/);
    expect(xmp).toMatch(/<pdfaid:amd>2005<\/pdfaid:amd>/);
  });

  it('SPEC-WRITER-ENSURE-TAGGED-005 PDF/A を宣言していない文書には PDF/A の宣言を足さない', async () => {
    const text = join(dir, 'plain.pdf');
    const tagged = join(dir, 'plain-tagged.pdf');
    await call('create_text_pdf', { text: 'body', outputPath: text });

    const body = await call('ensure_tagged', { inputPath: text, title: 'T', outputPath: tagged });

    expect(xmpOf(tagged)).not.toMatch(/pdfaid:/);
    expect(body.output.declares).toEqual({ pdfua: 1 });
  });
});
