/**
 * ページを写す 5 ツールは、運んだページから辿れるものだけを出力に入れる
 * （openspec/specs/page-copy・#34）
 *
 * 0.28.1 までは、名前辞書（§7.7.4）をそのまま運んでいた。`/Dests` の名前木（§12.3.2.4）の
 * 値はページを指すので、行き先のページとその `/Parent` から、元の文書のページツリーごと
 * 複写していた。S1000D Issue 7（56 MB・3,700 ページ）で `extract_pages` の 1 ページが
 * 65,750,567 バイト・オブジェクト 51,141 個になり、`split_pdf` はヒープが足りずに落ちた。
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractPages, mergePdfs, splitPdf } from '../src/services/page-ops-cos.js';

let dir: string;
let input: string;

/**
 * 5 ページ。各ページに「Page n」と書く。
 * - `/Names /Dests`: 中間節点の下に葉 2 枚。`p1`〜`p5` が各ページを指す（`p3` だけ /D を持つ辞書）
 * - 2 ページ目に、4 ページ目を明示的な行き先で指すリンク注釈
 */
async function makeInput(path: string): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3, 4, 5].map((n) => {
    const page = doc.addPage([300, 300]);
    page.drawText(`Page ${n}`, { x: 20, y: 250, size: 18, font });
    return page;
  });
  const ctx = doc.context;
  const dest = (i: number) => ctx.obj([pages[i].ref, 'Fit']);
  const leafA = ctx.register(
    ctx.obj({
      Limits: [PDFString.of('p1'), PDFString.of('p2')],
      Names: [PDFString.of('p1'), dest(0), PDFString.of('p2'), dest(1)],
    } as never),
  );
  const leafB = ctx.register(
    ctx.obj({
      Limits: [PDFString.of('p3'), PDFString.of('p5')],
      Names: [
        PDFString.of('p3'),
        ctx.obj({ D: [pages[2].ref, 'Fit'] }),
        PDFString.of('p4'),
        dest(3),
        PDFString.of('p5'),
        dest(4),
      ],
    } as never),
  );
  const tree = ctx.register(ctx.obj({ Kids: [leafA, leafB] }));
  doc.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: tree }));
  const link = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [10, 10, 100, 40],
      Dest: [pages[3].ref, 'Fit'],
    }),
  );
  pages[1].node.set(PDFName.of('Annots'), ctx.obj([link]));
  await writeFile(path, await doc.save({ useObjectStreams: false }));
}

async function load(bytesOrPath: Uint8Array | string): Promise<PDFDocument> {
  const bytes = typeof bytesOrPath === 'string' ? await readFile(bytesOrPath) : bytesOrPath;
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** 出力にある、/Type /Page の辞書の数（ページツリーから届くかどうかに関係なく数える）。 */
function pageObjectCount(doc: PDFDocument): number {
  let n = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page')) n++;
  }
  return n;
}

/** /Names /Dests の名前木を平らにして、名前 → 行き先の先頭のページ番号（1 始まり）にする。 */
function destsOf(doc: PDFDocument): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const root = names?.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const pageRefs = doc.getPages().map((p) => p.ref);
  const visit = (node: PDFDict) => {
    const pairs = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    for (let i = 0; pairs && i + 1 < pairs.size(); i += 2) {
      const key = (pairs.lookup(i) as PDFString).decodeText();
      let value = pairs.lookup(i + 1);
      if (value instanceof PDFDict) value = value.lookup(PDFName.of('D'));
      const first = (value as PDFArray).get(0);
      const idx = first instanceof PDFRef ? pageRefs.findIndex((r) => r === first) : -1;
      out.set(key, idx >= 0 ? idx + 1 : null);
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    for (let i = 0; kids && i < kids.size(); i++) visit(kids.lookup(i, PDFDict));
  };
  if (root) visit(root);
  return out;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-page-copy-'));
  input = join(dir, 'input.pdf');
  await makeInput(input);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('page copy (#34)', () => {
  it('SPEC-WRITER-PAGE-COPY-001: 取り出したページから辿れないページを出力に入れない', async () => {
    const result = await extractPages(input, '2', { returnBase64: true });
    const out = await load(Buffer.from(result.base64 as string, 'base64'));
    expect(out.getPageCount()).toBe(1);
    expect(pageObjectCount(out)).toBe(1);
    // 入力より小さい（0.28.1 では入力のページを全部持っていた）
    expect(Buffer.from(result.base64 as string, 'base64').length).toBeLessThan(
      (await readFile(input)).length,
    );
  });

  it('SPEC-WRITER-PAGE-COPY-001: 運ばないページへの参照は null にして、その数を警告で報告する', async () => {
    const result = await extractPages(input, '2', { returnBase64: true });
    const out = await load(Buffer.from(result.base64 as string, 'base64'));
    const annots = out.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
    const link = annots.lookup(0, PDFDict);
    const destArray = link.lookup(PDFName.of('Dest'), PDFArray);
    expect(destArray.get(0)).toBe(PDFNull);
    expect(result.warnings?.some((w) => w.startsWith('1 reference(s) to pages'))).toBe(true);
  });

  it('SPEC-WRITER-PAGE-COPY-002: 名前付きの行き先は、出力にあるページを指すものだけを残し、出力のページを指す', async () => {
    const result = await extractPages(input, '2-3', { returnBase64: true });
    const out = await load(Buffer.from(result.base64 as string, 'base64'));
    expect([...destsOf(out)]).toEqual([
      ['p2', 1],
      ['p3', 2],
    ]);
    expect(result.warnings).toContain(
      'Kept 2 of 5 named destinations (/Names /Dests, ISO 32000-2 §12.3.2.4): the other 3 point at pages that are not in the output.',
    );
  });

  it('SPEC-WRITER-PAGE-COPY-002: 行き先が 1 つも残らなければ /Dests を書かない', async () => {
    // 名前付きの行き先が 2 ページ目だけを指す文書から、1 ページ目を取り出す
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    const second = doc.addPage([100, 100]);
    const ctx = doc.context;
    const tree = ctx.register(
      ctx.obj({ Names: [PDFString.of('q'), ctx.obj([second.ref, 'Fit'])] } as never),
    );
    doc.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: tree }));
    const path = join(dir, 'only-page-2.pdf');
    await writeFile(path, await doc.save({ useObjectStreams: false }));
    const out = join(dir, 'none.pdf');
    const result = await extractPages(path, '1', { outputPath: out });
    expect((await load(out)).catalog.get(PDFName.of('Names'))).toBeUndefined();
    expect(result.warnings).toContain(
      'Kept 0 of 1 named destinations (/Names /Dests, ISO 32000-2 §12.3.2.4): the other 1 point at pages that are not in the output.',
    );
  });

  it('SPEC-WRITER-PAGE-COPY-001: split_pdf の各パートは自分のページと行き先だけを持つ', async () => {
    const result = await splitPdf(input, ['1-2', '3-5'], dir, 'part', {});
    const [a, b] = await Promise.all(result.files.map((f) => load(f.path)));
    expect(pageObjectCount(a)).toBe(2);
    expect(pageObjectCount(b)).toBe(3);
    expect([...destsOf(a)]).toEqual([
      ['p1', 1],
      ['p2', 2],
    ]);
    expect([...destsOf(b)]).toEqual([
      ['p3', 1],
      ['p4', 2],
      ['p5', 3],
    ]);
  });

  it('SPEC-WRITER-PAGE-COPY-002: すべてのページを写すときは、名前付きの行き先をすべて残す', async () => {
    const out = join(dir, 'merged.pdf');
    const result = await mergePdfs([input], { outputPath: out });
    const doc = await load(out);
    expect([...destsOf(doc).values()]).toEqual([1, 2, 3, 4, 5]);
    expect(result.warnings ?? []).not.toContainEqual(expect.stringContaining('named destinations'));
    // リンクの行き先も出力の 4 ページ目を指す
    const link = doc.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict);
    expect(link.lookup(PDFName.of('Dest'), PDFArray).get(0)).toBe(doc.getPage(3).ref);
  });
});

/**
 * 名前で書いたリンク注釈（#38）の検体。5 ページ・`/Names /Dests` に `p1`〜`p5`（バイト列）、
 * 目録の `/Dests` 辞書に `Chap`（名前オブジェクト、PDF 1.1）。1 ページ目に 4 つのリンク:
 *   0: `/Dest (p4)`                       … 名前（バイト列）
 *   1: `/A << /S /GoTo /D (p1) >>`        … GoTo の名前
 *   2: `/A << /S /GoToR /F (other.pdf) /D (p2) >>` … 別のファイルの名前（触らない）
 *   3: `/Dest /Chap`                      … 名前オブジェクト（目録の /Dests で引く）
 */
async function makeNamedLinkInput(path: string): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3, 4, 5].map((n) => {
    const page = doc.addPage([300, 300]);
    page.drawText(`Page ${n}`, { x: 20, y: 250, size: 18, font });
    return page;
  });
  const ctx = doc.context;
  const names: unknown[] = [];
  for (const [i, p] of pages.entries())
    names.push(PDFString.of(`p${i + 1}`), ctx.obj([p.ref, 'Fit']));
  doc.catalog.set(
    PDFName.of('Names'),
    ctx.obj({ Dests: ctx.register(ctx.obj({ Names: names } as never)) }),
  );
  doc.catalog.set(PDFName.of('Dests'), ctx.obj({ Chap: [pages[4].ref, 'Fit'] }));
  const rect = (i: number) => [10, 10 + i * 40, 100, 40 + i * 40];
  const links = [
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(0), Dest: PDFString.of('p4') }),
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect(1),
      A: ctx.obj({ S: 'GoTo', D: PDFString.of('p1') }),
    }),
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect(2),
      A: ctx.obj({ S: 'GoToR', F: PDFString.of('other.pdf'), D: PDFString.of('p2') }),
    }),
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(3), Dest: PDFName.of('Chap') }),
  ].map((l) => ctx.register(l as never));
  pages[0].node.set(PDFName.of('Annots'), ctx.obj(links));
  await writeFile(path, await doc.save({ useObjectStreams: false }));
}

/** 出力の 1 ページ目のリンク注釈を、`/Dest` と `/A` の有無と中身で並べる。 */
function linksOfFirstPage(doc: PDFDocument) {
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  return Array.from({ length: annots.size() }, (_, i) => {
    const link = annots.lookup(i, PDFDict);
    const dest = link.lookup(PDFName.of('Dest'));
    const action = link.lookupMaybe(PDFName.of('A'), PDFDict);
    return {
      dest: dest instanceof PDFString ? dest.decodeText() : (dest?.toString() ?? null),
      action: action ? (action.get(PDFName.of('S'))?.toString() ?? null) : null,
    };
  });
}

describe('page copy: links to named destinations (#38)', () => {
  let named: string;
  beforeAll(async () => {
    named = join(dir, 'named-links.pdf');
    await makeNamedLinkInput(named);
  });

  it('SPEC-WRITER-PAGE-COPY-003: 名前が出力に無いリンクは行き先を外し、名前が残るリンクと名前以外のリンクは変えない', async () => {
    const out = join(dir, 'named-p1.pdf');
    const result = await extractPages(named, '1', { outputPath: out });
    const doc = await load(out);
    expect(linksOfFirstPage(doc)).toEqual([
      { dest: null, action: null },
      { dest: null, action: '/GoTo' },
      { dest: null, action: '/GoToR' },
      { dest: null, action: null },
    ]);
    expect(result.warnings ?? []).toContainEqual(
      expect.stringMatching(/Removed the destination of 2 link annotation/),
    );
  });

  it('SPEC-WRITER-PAGE-COPY-003: 名前がすべて出力に残るときは、バイト列の名前のリンクを変えない', async () => {
    const out = join(dir, 'named-all.pdf');
    const result = await mergePdfs([named], { outputPath: out });
    const doc = await load(out);
    expect(linksOfFirstPage(doc)).toEqual([
      { dest: 'p4', action: null },
      { dest: null, action: '/GoTo' },
      { dest: null, action: '/GoToR' },
      { dest: null, action: null },
    ]);
    expect(result.warnings ?? []).toContainEqual(
      expect.stringMatching(/Removed the destination of 1 link annotation/),
    );
  });

  it('SPEC-WRITER-PAGE-COPY-003: split_pdf は、パートごとに外したリンクの数を書く', async () => {
    const result = await splitPdf(named, ['1', '2-5'], dir, 'named-part', {});
    const first = await load(result.files[0].path);
    expect(
      linksOfFirstPage(first).filter((l) => l.dest === null && l.action === null),
    ).toHaveLength(2);
    expect(result.warnings ?? []).toContainEqual(expect.stringMatching(/part 1: 2/));
  });
});
