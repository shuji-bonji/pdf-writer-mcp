/**
 * 編集の出口で `/ModDate` と `xmp:ModifyDate` を同じ時刻にする（#101・#110。変更 sync-xmp-modify-date）
 *
 *   SPEC-WRITER-OUTPUT-VERSION-011: `/ModDate` を書く編集は `xmp:ModifyDate` を同じ時刻にする
 *   SPEC-WRITER-OUTPUT-VERSION-012: XMP の日時を合わせられないときは警告する
 *   SPEC-WRITER-OUTPUT-VERSION-013: PDF/A-4 の文書の編集は Info 辞書を作らない
 *
 * 0.45.0 までは、`set_metadata`・ページ操作・`ensure_pdfa` のほかの編集ツールが `/ModDate` だけを
 * 進めていた。**同じ秒のうちに作って編集すると差が出ない**ので、ここでは `SOURCE_DATE_EPOCH` を
 * 呼び出しの間で進めて、入力と出力の時刻を別にする。
 *
 * 読み戻しは normativepdf の `PdfDocumentEditor`（増分更新を重ねた結果を読む）で行う。
 * 描画は標準 14 書体（ASCII）なので、フォントの無い環境でも走る。
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CosObject, dictGet, dictGetRaw, encryptPdf, PdfDocumentEditor } from 'normativepdf';
import { PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addAnnotation } from '../src/services/edit-annotation.js';
import { addBookmarks } from '../src/services/edit-bookmarks.js';
import { ensurePdfa } from '../src/services/edit-ensure-pdfa.js';
import { addWatermark, stampPageNumbers } from '../src/services/edit-stamp.js';
import { withModifyDate } from '../src/services/mod-date.js';
import { handleCreateTextPdf } from '../src/tools/handlers.js';
import { seededRandom } from './helpers/encrypted-specimens.js';

/** 入力を作る時刻と、編集する時刻（100 秒後） */
const CREATED = 1_800_000_000;
const EDITED = CREATED + 100;
const CREATED_ISO = '2027-01-15T08:00:00Z';
const EDITED_ISO = '2027-01-15T08:01:40Z';
const EDITED_PDF = "D:20270115080140+00'00'";

let dir: string;
const savedEpoch = process.env.SOURCE_DATE_EPOCH;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-moddate-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => {
  if (savedEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
  else process.env.SOURCE_DATE_EPOCH = savedEpoch;
});

const at = (epoch: number): void => {
  process.env.SOURCE_DATE_EPOCH = String(epoch);
};

/** writer が作るタグ付きの文書（XMP に `xmp:ModifyDate` を持つ）。時刻は `CREATED` */
async function makeTagged(name: string): Promise<string> {
  at(CREATED);
  const path = join(dir, name);
  await handleCreateTextPdf({
    text: 'hello',
    tagged: true,
    title: 'T',
    lang: 'en',
    outputPath: path,
  });
  return path;
}

/** XMP のパケット。`body` を `rdf:RDF` の中に置く */
const packet = (body: string): string =>
  `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n` +
  `<x:xmpmeta xmlns:x="adobe:ns:meta/">\n` +
  `  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n` +
  `${body}\n` +
  `  </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end="w"?>`;

/** pdf-lib で 1 ページの文書を作る。`metadata` があれば `/Metadata` に置く（辞書の項目は `extra`） */
async function makeWithMetadata(
  name: string,
  metadata?: { bytes: Uint8Array | string; extra?: Record<string, string> },
): Promise<string> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([400, 600]);
  doc.setModificationDate(new Date(CREATED * 1000));
  if (metadata !== undefined) {
    // pdf-lib は文字列を 1 文字 1 バイトで書くので、UTF-8 のバイト列にしてから渡す
    const bytes =
      typeof metadata.bytes === 'string'
        ? new TextEncoder().encode(metadata.bytes)
        : metadata.bytes;
    const stream = doc.context.stream(bytes, {
      Type: 'Metadata',
      Subtype: 'XML',
      ...(metadata.extra ?? {}),
    });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
  }
  const path = join(dir, name);
  await writeFile(path, await doc.save({ useObjectStreams: false }));
  return path;
}

interface Dates {
  /** トレーラに `/Info` があるか */
  hasInfo: boolean;
  /** Info の `/ModDate`（文字列のまま） */
  modDate: string | undefined;
  /** catalog に `/Metadata` があるか */
  hasMetadata: boolean;
  /** XMP のパケット（Filter の無いストリームだけを読む） */
  xmp: string | undefined;
  /** `xmp:ModifyDate` の値（要素の形） */
  xmpModify: string | undefined;
  /** `xmp:MetadataDate` の値（要素の形） */
  xmpMetadataDate: string | undefined;
}

/** 出力を開き直して、更新日時にかかわる値を読む */
async function readDates(path: string): Promise<Dates> {
  const editor = await PdfDocumentEditor.open(new Uint8Array(await readFile(path)));
  const infoRaw = dictGetRaw(editor.trailer(), 'Info');
  const info = infoRaw === undefined ? undefined : await editor.resolve(infoRaw);
  const mod = info?.kind === 'dict' ? dictGet(info, 'ModDate') : undefined;
  const catalog = await editor.resolve(dictGetRaw(editor.trailer(), 'Root') as CosObject);
  const metaRaw = catalog.kind === 'dict' ? dictGetRaw(catalog, 'Metadata') : undefined;
  const meta = metaRaw === undefined ? undefined : await editor.resolve(metaRaw);
  const xmp =
    meta?.kind === 'stream' && dictGet(meta.dict, 'Filter') === undefined
      ? new TextDecoder().decode(meta.raw)
      : undefined;
  return {
    hasInfo: info?.kind === 'dict',
    modDate: mod?.kind === 'string' ? Buffer.from(mod.bytes).toString('latin1') : undefined,
    hasMetadata: metaRaw !== undefined,
    xmp,
    xmpModify: /<xmp:ModifyDate>([^<]*)<\/xmp:ModifyDate>/.exec(xmp ?? '')?.[1],
    xmpMetadataDate: /<xmp:MetadataDate>([^<]*)<\/xmp:MetadataDate>/.exec(xmp ?? '')?.[1],
  };
}

/** 認証署名（DocMDP の `P`）を持つ署名フィールドを足す。署名の値は検査しないので形だけ */
async function certify(path: string, p: number): Promise<void> {
  const nm = (value: string): CosObject => ({ kind: 'name', value });
  const dc = (entries: Record<string, CosObject>): CosObject => ({
    kind: 'dict',
    entries: new Map(Object.entries(entries)),
  });
  const editor = await PdfDocumentEditor.open(new Uint8Array(await readFile(path)));
  const value = dc({
    Type: nm('Sig'),
    Filter: nm('Adobe.PPKLite'),
    Reference: {
      kind: 'array',
      items: [
        dc({
          TransformMethod: nm('DocMDP'),
          TransformParams: dc({
            Type: nm('TransformParams'),
            P: { kind: 'integer', value: p },
            V: nm('1.2'),
          }),
        }),
      ],
    },
  });
  const field = await editor.allocate(
    dc({
      FT: nm('Sig'),
      T: { kind: 'string', bytes: new TextEncoder().encode('Signature1'), form: 'literal' },
      V: value,
    }),
  );
  const rootRaw = dictGetRaw(editor.trailer(), 'Root') as CosObject;
  const catalog = await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict' || rootRaw.kind !== 'ref') throw new Error('certify: no catalog');
  const entries = new Map(catalog.entries);
  entries.set(
    'AcroForm',
    dc({ Fields: { kind: 'array', items: [field] }, SigFlags: { kind: 'integer', value: 3 } }),
  );
  editor.set(rootRaw.objectNumber, { kind: 'dict', entries }, rootRaw.generationNumber);
  await writeFile(path, await editor.save({}));
}

describe('SPEC-WRITER-OUTPUT-VERSION-011 /ModDate を書く編集は xmp:ModifyDate を同じ時刻にする', () => {
  it('SPEC-WRITER-OUTPUT-VERSION-011 XMP を持つ文書にしおりを足す', async () => {
    const input = await makeTagged('a.pdf');
    const before = await readDates(input);
    expect(before.xmpModify).toBe(CREATED_ISO);

    at(EDITED);
    const output = join(dir, 'a-out.pdf');
    await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-011 増分更新でページ番号を押す', async () => {
    const input = await makeTagged('b.pdf');
    const original = await readFile(input);

    at(EDITED);
    const output = join(dir, 'b-out.pdf');
    const result = await stampPageNumbers({
      inputPath: input,
      outputPath: output,
      preserveSignatures: true,
    });
    expect(result.incremental).toBe(true);

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
    const out = await readFile(output);
    expect(Buffer.compare(out.subarray(0, original.length), original)).toBe(0);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-011 認証署名つきの文書に注釈を足す', async () => {
    const input = await makeWithMetadata('c.pdf', {
      bytes: packet(
        `    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">\n` +
          `      <xmp:ModifyDate>${CREATED_ISO}</xmp:ModifyDate>\n` +
          `    </rdf:Description>`,
      ),
    });
    await certify(input, 3);
    const original = await readFile(input);

    at(EDITED);
    const output = join(dir, 'c-out.pdf');
    const result = await addAnnotation({
      inputPath: input,
      outputPath: output,
      page: 1,
      type: 'text',
      rect: { x1: 72, y1: 500, x2: 120, y2: 540 },
      contents: 'note',
      preserveSignatures: true,
    });
    expect(result.incremental).toBe(true);

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
    const out = await readFile(output);
    expect(Buffer.compare(out.subarray(0, original.length), original)).toBe(0);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-011 日時のほかの値は変わらない', async () => {
    const xmp = packet(
      `    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"\n` +
        `        xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:acme="http://example.com/ns/acme/">\n` +
        `      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">題名</rdf:li></rdf:Alt></dc:title>\n` +
        `      <xmp:CreateDate>2020-01-01T00:00:00Z</xmp:CreateDate>\n` +
        `      <xmp:ModifyDate>${CREATED_ISO}</xmp:ModifyDate>\n` +
        `      <xmp:MetadataDate>${CREATED_ISO}</xmp:MetadataDate>\n` +
        `      <acme:ticket>A-1024</acme:ticket>\n` +
        `    </rdf:Description>`,
    );
    const input = await makeWithMetadata('d.pdf', { bytes: xmp });

    at(EDITED);
    const output = join(dir, 'd-out.pdf');
    await addWatermark({ inputPath: input, outputPath: output, text: 'DRAFT' });

    const after = await readDates(output);
    expect(after.xmpModify).toBe(EDITED_ISO);
    expect(after.xmpMetadataDate).toBe(EDITED_ISO);
    // 2 つの日時の値を元に戻すと、入力のパケットと 1 バイトも違わない
    expect(after.xmp?.replaceAll(EDITED_ISO, CREATED_ISO)).toBe(xmp);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-011 XMP の無い文書', async () => {
    const input = await makeWithMetadata('e.pdf');

    at(EDITED);
    const output = join(dir, 'e-out.pdf');
    await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    const after = await readDates(output);
    expect(after.hasMetadata).toBe(false);
    expect(after.modDate).toBe(EDITED_PDF);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-011 xmp:ModifyDate の無い XMP', async () => {
    const body =
      `    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
      `      <dc:format>application/pdf</dc:format>\n` +
      `    </rdf:Description>`;
    const input = await makeWithMetadata('f.pdf', { bytes: packet(body) });

    at(EDITED);
    const output = join(dir, 'f-out.pdf');
    await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
    expect(after.xmpMetadataDate).toBeUndefined();
    expect(after.xmp).toContain(body);
  });
});

describe('SPEC-WRITER-OUTPUT-VERSION-012 XMP の日時を合わせられないときは警告する', () => {
  it('SPEC-WRITER-OUTPUT-VERSION-012 復号できない XMP を持つ文書', async () => {
    // /Filter /FlateDecode を名乗るが、中身は Flate として読めない
    const input = await makeWithMetadata('g.pdf', {
      bytes: new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]),
      extra: { Filter: 'FlateDecode' },
    });

    at(EDITED);
    const output = join(dir, 'g-out.pdf');
    const result = await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    expect(result.warnings?.join('\n')).toMatch(/xmp:ModifyDate was not updated/);
    const doc = await PDFDocument.load(await readFile(output), { updateMetadata: false });
    expect(doc.catalog.get(PDFName.of('Outlines'))).toBeDefined();
  });
});

describe('SPEC-WRITER-OUTPUT-VERSION-013 PDF/A-4 の文書の編集は Info 辞書を作らない', () => {
  /** `ensure_pdfa` で PDF/A を名乗らせた文書（フォントを使わない 1 ページ）。時刻は `CREATED` */
  async function makePdfa(name: string, flavour: 'pdfa-3b' | 'pdfa-4'): Promise<string> {
    const source = await makeWithMetadata(`src-${name}`);
    at(CREATED);
    const path = join(dir, name);
    await ensurePdfa({ inputPath: source, outputPath: path, flavour, title: 'T' });
    return path;
  }

  it('SPEC-WRITER-OUTPUT-VERSION-013 PDF/A-4 の文書にしおりを足す', async () => {
    const input = await makePdfa('h.pdf', 'pdfa-4');
    const before = await readDates(input);
    expect(before.hasInfo).toBe(false);
    expect(before.xmpModify).toBe(CREATED_ISO);

    at(EDITED);
    const output = join(dir, 'h-out.pdf');
    await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    const after = await readDates(output);
    expect(after.hasInfo).toBe(false);
    expect(after.xmpModify).toBe(EDITED_ISO);
  });

  it('SPEC-WRITER-OUTPUT-VERSION-013 PDF/A-3b の文書にしおりを足す', async () => {
    const input = await makePdfa('i.pdf', 'pdfa-3b');

    at(EDITED);
    const output = join(dir, 'i-out.pdf');
    await addBookmarks({
      inputPath: input,
      outputPath: output,
      bookmarks: [{ title: 'x', page: 1 }],
    });

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
  });
});

/**
 * 暗号化された文書（`V` 5・`R` 6・`AESV3`、利用者パスワードは空、`P` -4）。
 * XMP のストリームも暗号化されている（`EncryptMetadata` は既定の true）。
 */
function encryptedWithXmp(): Uint8Array {
  const nm = (value: string): CosObject => ({ kind: 'name', value });
  const int = (value: number): CosObject => ({ kind: 'integer', value });
  const rf = (objectNumber: number): CosObject => ({
    kind: 'ref',
    objectNumber,
    generationNumber: 0,
  });
  const entries = (items: Record<string, CosObject>): Map<string, CosObject> =>
    new Map(Object.entries(items));
  const dc = (items: Record<string, CosObject>): CosObject => ({
    kind: 'dict',
    entries: entries(items),
  });
  const xmp = new TextEncoder().encode(
    packet(
      `    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">\n` +
        `      <xmp:ModifyDate>${CREATED_ISO}</xmp:ModifyDate>\n` +
        `    </rdf:Description>`,
    ),
  );
  const objects: CosObject[] = [
    dc({ Type: nm('Catalog'), Pages: rf(2), Metadata: rf(4) }),
    dc({ Type: nm('Pages'), Kids: { kind: 'array', items: [rf(3)] }, Count: int(1) }),
    dc({
      Type: nm('Page'),
      Parent: rf(2),
      Resources: dc({}),
      MediaBox: { kind: 'array', items: [int(0), int(0), int(612), int(792)] },
    }),
    {
      kind: 'stream',
      dict: {
        kind: 'dict',
        entries: entries({ Type: nm('Metadata'), Subtype: nm('XML'), Length: int(xmp.length) }),
      },
      raw: xmp,
    } as CosObject,
  ];
  return encryptPdf(
    objects.map((object, i) => ({ objectNumber: i + 1, generationNumber: 0, object })) as never,
    dc({ Size: int(objects.length + 1), Root: rf(1) }) as never,
    {
      method: 'AESV3',
      userPassword: new Uint8Array(),
      ownerPassword: new TextEncoder().encode('owner'),
      permissions: { p: -4 },
      random: seededRandom(11),
    },
  );
}

describe('暗号化された文書への増分更新（#95 の経路）', () => {
  it('足した XMP は文書の鍵で暗号化され、開き直すと xmp:ModifyDate が編集の時刻になっている', async () => {
    const input = join(dir, 'enc.pdf');
    const original = encryptedWithXmp();
    await writeFile(input, original);
    expect((await readDates(input)).xmpModify).toBe(CREATED_ISO);

    at(EDITED);
    const output = join(dir, 'enc-out.pdf');
    const result = await stampPageNumbers({
      inputPath: input,
      outputPath: output,
      preserveSignatures: true,
    });
    expect(result.incremental).toBe(true);

    const after = await readDates(output);
    expect(after.modDate).toBe(EDITED_PDF);
    expect(after.xmpModify).toBe(EDITED_ISO);
    // 足した部分に、日時が平文で残っていない
    const out = await readFile(output);
    expect(Buffer.compare(out.subarray(0, original.length), original)).toBe(0);
    expect(out.subarray(original.length).toString('latin1')).not.toContain(EDITED_ISO);
  });
});

describe('withModifyDate（パケットの書き換え）', () => {
  const when = new Date(EDITED * 1000);

  it('属性の形の xmp:ModifyDate と xmp:MetadataDate を置き換える', () => {
    const xmp = packet(
      `    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"\n` +
        `        xmp:ModifyDate="2026-12-29T00:03:40+00:00" xmp:MetadataDate='2026-12-29T00:03:40+00:00'/>`,
    );
    const next = withModifyDate(xmp, when);
    expect(next).toContain(`xmp:ModifyDate="${EDITED_ISO}"`);
    expect(next).toContain(`xmp:MetadataDate='${EDITED_ISO}'`);
    expect(next).not.toContain('<xmp:ModifyDate>');
  });

  it('名前空間が別の接頭辞（xap）で宣言されていても、その項目を置き換える', () => {
    const xmp = packet(
      `    <rdf:Description rdf:about="" xmlns:xap="http://ns.adobe.com/xap/1.0/">\n` +
        `      <xap:ModifyDate>${CREATED_ISO}</xap:ModifyDate>\n` +
        `    </rdf:Description>`,
    );
    const next = withModifyDate(xmp, when);
    expect(next).toContain(`<xap:ModifyDate>${EDITED_ISO}</xap:ModifyDate>`);
    expect(next).not.toContain('<xmp:ModifyDate>');
  });

  it('同じ時刻が既に書いてあれば、パケットを変えない', () => {
    const xmp = packet(
      `    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">\n` +
        `      <xmp:ModifyDate>${EDITED_ISO}</xmp:ModifyDate>\n` +
        `    </rdf:Description>`,
    );
    expect(withModifyDate(xmp, when)).toBe(xmp);
  });

  it('rdf:RDF の閉じタグが無いパケットには足さず、null を返す', () => {
    expect(withModifyDate('<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>', when)).toBeNull();
  });
});
