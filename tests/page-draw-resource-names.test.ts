/**
 * ページへ描き足すツールを重ねて掛けたときの、資源名の重なり（#100）。
 *
 * `stamp_page_numbers` と `add_watermark` は、ページの `/Resources` にフォントと
 * `/ExtGState` を名前で登録し、足した内容ストリームからその名前で引く（§7.8.3）。
 * 以前は名前が固定（`PWMF0`・`PWMGS0`）だったので、2 回目の呼び出しが 1 回目の名前の値を
 * 置き換え、1 回目のストリームが別のフォント・別の不透明度で描かれた
 * （「1 / 1」が「FADAF」になった）。
 *
 * ここで確かめること: **先に足したストリームが引く名前の値が、後の呼び出しで変わらない。**
 * 標準フォントでは 2 つの呼び出しが同じ字形を指すので見た目では分からない。だから
 * 参照（オブジェクト番号）で比べる。埋め込みフォントがあるときは、ToUnicode で文字に
 * 戻して比べる。
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addWatermark, stampPageNumbers } from '../src/services/edit-stamp.js';
import { withSignatureField } from './helpers/signature-field.js';

const fontPath = process.env.TEST_FONT_PATH;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-resource-names-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 中身の無い 1 ページの PDF（署名つきにもできる） */
async function makeBlank(name: string, signed = false): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]);
  const bytes = await doc.save({ useObjectStreams: false });
  const path = join(dir, name);
  await writeFile(path, signed ? await withSignatureField(bytes) : bytes);
  return path;
}

function streamText(stream: PDFRawStream): string {
  const bytes = Buffer.from(stream.contents);
  const filter = stream.dict.get(PDFName.of('Filter'));
  return (filter === undefined ? bytes : inflateSync(bytes)).toString('latin1');
}

/** 描き足した 1 本のストリームが、どの名前でどの資源を引いているか */
interface Drawn {
  /** `Tf` の名前 */
  fontName: string;
  /** その名前がページの `/Resources /Font` で指す参照（`12 0 R`） */
  fontRef: string;
  /** `gs` の名前（不透明のときは無い） */
  gsName?: string;
  /** その名前が指す `/ExtGState` の `/ca` */
  ca?: number;
  /** `Tj` の 16 進文字列 */
  shown: string;
  /** ToUnicode で戻した文字（埋め込みフォントのときだけ意味を持つ） */
  text: string;
}

/** ToUnicode の `bfchar`・`bfrange` を「コード → 文字」に読む */
function toUnicodeMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  const decode = (hex: string): string =>
    (hex.match(/.{4}/g) ?? []).map((u) => String.fromCharCode(Number.parseInt(u, 16))).join('');
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of (block[1] as string).matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      map.set(Number.parseInt(m[1] as string, 16), decode(m[2] as string));
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of (block[1] as string).matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,
    )) {
      const lo = Number.parseInt(m[1] as string, 16);
      const hi = Number.parseInt(m[2] as string, 16);
      const base = Number.parseInt(m[3] as string, 16);
      for (let code = lo; code <= hi; code += 1) {
        map.set(code, String.fromCharCode(base + code - lo));
      }
    }
  }
  return map;
}

/** 1 ページ目の `/Contents` の各ストリームを、引いている資源つきで読む */
async function drawnStreams(path: string): Promise<Drawn[]> {
  const doc = await PDFDocument.load(await readFile(path), { updateMetadata: false });
  const page = doc.getPage(0);
  const resources = page.node.Resources() as PDFDict;
  const fonts = resources.lookup(PDFName.of('Font'), PDFDict);
  const states = resources.lookupMaybe(PDFName.of('ExtGState'), PDFDict);
  const contents = page.node.lookup(PDFName.of('Contents'));
  const refs = contents instanceof PDFArray ? contents.asArray() : [];

  const out: Drawn[] = [];
  for (const ref of refs) {
    const content = streamText(doc.context.lookup(ref, PDFRawStream));
    const tf = /\/(\S+)\s+[\d.]+\s+Tf/.exec(content);
    const tj = /<([0-9A-Fa-f]+)>\s*Tj/.exec(content);
    if (tf === null || tj === null) continue;
    const fontName = tf[1] as string;
    const shown = tj[1] as string;
    const fontRef = fonts.get(PDFName.of(fontName));
    const drawn: Drawn = { fontName, fontRef: String(fontRef), shown, text: '' };

    const fontDict = fontRef instanceof PDFRef ? doc.context.lookup(fontRef, PDFDict) : undefined;
    const toUnicode = fontDict?.lookupMaybe(PDFName.of('ToUnicode'), PDFRawStream);
    if (toUnicode !== undefined) {
      const map = toUnicodeMap(streamText(toUnicode));
      drawn.text = (shown.match(/.{4}/g) ?? [])
        .map((code) => map.get(Number.parseInt(code, 16)) ?? '\uFFFD')
        .join('');
    }

    const gs = /\/(\S+)\s+gs/.exec(content);
    if (gs !== null) {
      drawn.gsName = gs[1] as string;
      const state = states?.lookupMaybe(PDFName.of(drawn.gsName), PDFDict);
      drawn.ca = state?.lookupMaybe(PDFName.of('ca'), PDFNumber)?.asNumber();
    }
    out.push(drawn);
  }
  return out;
}

describe('ページへ描き足すツールを重ねて掛ける（#100）', () => {
  it('ページ番号のあとに透かしを足しても、ページ番号のストリームが引くフォントは変わらない', async () => {
    const input = await makeBlank('a.pdf');
    const stamped = join(dir, 'a-stamped.pdf');
    const both = join(dir, 'a-both.pdf');
    await stampPageNumbers({ inputPath: input, outputPath: stamped, format: '{n} / {total}' });
    const [before] = await drawnStreams(stamped);

    await addWatermark({ inputPath: stamped, outputPath: both, text: 'DRAFT' });
    const after = await drawnStreams(both);

    expect(after).toHaveLength(2);
    const number = after.find((d) => d.shown === before?.shown);
    expect(number?.fontName).toBe(before?.fontName);
    expect(number?.fontRef).toBe(before?.fontRef);
    // 2 本のストリームは別の名前で、別のフォントを引く
    expect(new Set(after.map((d) => d.fontName)).size).toBe(2);
    expect(new Set(after.map((d) => d.fontRef)).size).toBe(2);
  });

  it('透かしのあとにページ番号を押しても、透かしのストリームが引くフォントと不透明度は変わらない', async () => {
    const input = await makeBlank('b.pdf');
    const marked = join(dir, 'b-marked.pdf');
    const both = join(dir, 'b-both.pdf');
    await addWatermark({ inputPath: input, outputPath: marked, text: 'DRAFT', opacity: 0.2 });
    const [before] = await drawnStreams(marked);

    await stampPageNumbers({ inputPath: marked, outputPath: both });
    const after = await drawnStreams(both);

    expect(after).toHaveLength(2);
    const mark = after.find((d) => d.gsName !== undefined);
    expect(mark?.fontRef).toBe(before?.fontRef);
    expect(mark?.ca).toBe(0.2);
    expect(new Set(after.map((d) => d.fontName)).size).toBe(2);
  });

  it('透かしを 2 回足すと、それぞれが自分のフォントと不透明度で残る', async () => {
    const input = await makeBlank('c.pdf');
    const first = join(dir, 'c-1.pdf');
    const second = join(dir, 'c-2.pdf');
    await addWatermark({ inputPath: input, outputPath: first, text: 'DRAFT', opacity: 0.2 });
    const [before] = await drawnStreams(first);
    await addWatermark({ inputPath: first, outputPath: second, text: 'COPY', opacity: 0.8 });

    const after = await drawnStreams(second);
    expect(after).toHaveLength(2);
    const draft = after.find((d) => d.shown === before?.shown);
    const copy = after.find((d) => d.shown !== before?.shown);
    expect(draft?.fontRef).toBe(before?.fontRef);
    expect(draft?.ca).toBe(0.2);
    expect(copy?.ca).toBe(0.8);
    expect(copy?.gsName).not.toBe(draft?.gsName);
  });

  it('ページ番号を 2 回押すと、それぞれが自分のフォントで残る', async () => {
    const input = await makeBlank('d.pdf');
    const first = join(dir, 'd-1.pdf');
    const second = join(dir, 'd-2.pdf');
    await stampPageNumbers({ inputPath: input, outputPath: first, format: '{n} / {total}' });
    const [before] = await drawnStreams(first);
    await stampPageNumbers({
      inputPath: first,
      outputPath: second,
      format: 'Page {n}',
      position: 'top-center',
    });

    const after = await drawnStreams(second);
    expect(after).toHaveLength(2);
    expect(after.find((d) => d.shown === before?.shown)?.fontRef).toBe(before?.fontRef);
    expect(new Set(after.map((d) => d.fontName)).size).toBe(2);
  });

  it('preserveSignatures の増分で重ねても、先の増分が足したフォントは変わらない', async () => {
    const input = await makeBlank('e.pdf', true);
    const stamped = join(dir, 'e-stamped.pdf');
    const both = join(dir, 'e-both.pdf');
    const first = await stampPageNumbers({
      inputPath: input,
      outputPath: stamped,
      format: '{n} / {total}',
      preserveSignatures: true,
    });
    expect(first.incremental).toBe(true);
    const [before] = await drawnStreams(stamped);

    const second = await addWatermark({
      inputPath: stamped,
      outputPath: both,
      text: 'DRAFT',
      preserveSignatures: true,
    });
    expect(second.incremental).toBe(true);

    const after = await drawnStreams(both);
    expect(after).toHaveLength(2);
    expect(after.find((d) => d.shown === before?.shown)?.fontRef).toBe(before?.fontRef);
    expect(new Set(after.map((d) => d.fontRef)).size).toBe(2);
    // 先の増分までのバイトはそのまま
    const head = await readFile(stamped);
    const out = await readFile(both);
    expect(Buffer.compare(out.subarray(0, head.length), head)).toBe(0);
  });

  it('ページ資源に同じ頭の名前が既にあれば、その次の番号を使う', async () => {
    const input = await makeBlank('f.pdf');
    const output = join(dir, 'f-out.pdf');
    // 入力のページが、既に PWMF0 という名前で別のフォントを持っている
    const doc = await PDFDocument.load(await readFile(input));
    const existing = doc.context.register(
      doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier' }),
    );
    doc
      .getPage(0)
      .node.set(PDFName.of('Resources'), doc.context.obj({ Font: { PWMF0: existing } }));
    await writeFile(input, await doc.save({ useObjectStreams: false }));

    await stampPageNumbers({ inputPath: input, outputPath: output });

    const out = await PDFDocument.load(await readFile(output), { updateMetadata: false });
    const fonts = (out.getPage(0).node.Resources() as PDFDict).lookup(PDFName.of('Font'), PDFDict);
    const kept = fonts.lookup(PDFName.of('PWMF0'), PDFDict);
    expect(String(kept.get(PDFName.of('BaseFont')))).toBe('/Courier');
    const [drawn] = await drawnStreams(output);
    expect(drawn?.fontName).toBe('PWMF1');
  });
});

describe.skipIf(!fontPath)('埋め込みフォントで重ねて掛ける（#100）', () => {
  it('ページ番号のあとに透かしを足しても、ページ番号は押した文字のまま読める', async () => {
    const input = await makeBlank('g.pdf');
    const stamped = join(dir, 'g-stamped.pdf');
    const both = join(dir, 'g-both.pdf');
    await stampPageNumbers({
      inputPath: input,
      outputPath: stamped,
      format: '{n} / {total}',
      fontPath,
    });
    await addWatermark({ inputPath: stamped, outputPath: both, text: 'DRAFT', fontPath });

    const texts = (await drawnStreams(both)).map((d) => d.text).sort();
    expect(texts).toEqual(['1 / 1', 'DRAFT']);
  });

  it('透かしのあとにページ番号を押しても、透かしは足した文字のまま読める', async () => {
    const input = await makeBlank('h.pdf');
    const marked = join(dir, 'h-marked.pdf');
    const both = join(dir, 'h-both.pdf');
    await addWatermark({ inputPath: input, outputPath: marked, text: '社外秘', fontPath });
    await stampPageNumbers({
      inputPath: marked,
      outputPath: both,
      format: '{n} / {total}',
      fontPath,
    });

    const texts = (await drawnStreams(both)).map((d) => d.text).sort();
    expect(texts).toEqual(['1 / 1', '社外秘']);
  });
});
