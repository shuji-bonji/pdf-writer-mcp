/**
 * `fill_form`・`flatten_form` を重ねて掛けたときの、フォントの資源名の重なり（#105）。
 *
 * 外観ストリームは `/Resources /Font` の名前でフォントを引き、`/DA` も同じ名前を
 * `/AcroForm /DR /Font` から引く（R-12.7.4.3-7）。以前は名前がフォントの名前
 * （`NotoSansJP-Regular`）そのままだった。埋め込みフォントは呼び出しごとに別のサブセット
 * なのに、同名の資源は残す（R-12.7.4.3-13）ので、2 回目に作り直した外観ストリームが
 * 1 回目のサブセットを引き、「東京都港区」が「田太」「郎山」と描かれた。
 *
 * ここで確かめること: **外観ストリームの `Tj` を、そのストリームが引くフォントの ToUnicode で
 * 戻すと、入れた値になる。** `/V` は正しく入るので、値の文字列では分からない。
 * 標準フォントでは 2 つの呼び出しが同じ字形を指すので、名前と参照で比べる。
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fillForm, flattenFormTool } from '../src/services/edit-form.js';

const fontPath = process.env.TEST_FONT_PATH;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pwm-form-font-names-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * テキストフィールド `a`・`b` を持つ 1 ページの PDF。pdf-lib は空の外観ストリームを作り、
 * その `/Resources /Font` に `/Helvetica`（標準 14 書体）を載せる。`/DR` はまだ無い。
 */
async function makeForm(name: string, edit?: (doc: PDFDocument) => Promise<void>): Promise<string> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();
  form.createTextField('a').addToPage(page, { x: 20, y: 200, width: 300, height: 30 });
  form.createTextField('b').addToPage(page, { x: 20, y: 120, width: 300, height: 30 });
  await edit?.(doc);
  const path = join(dir, name);
  await writeFile(path, await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
  return path;
}

function streamText(stream: PDFRawStream): string {
  const bytes = Buffer.from(stream.contents);
  const filter = stream.dict.get(PDFName.of('Filter'));
  return (filter === undefined ? bytes : inflateSync(bytes)).toString('latin1');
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

/** 1 本の Form XObject が、どの名前でどのフォントを引き、何を描いているか */
interface Drawn {
  /** `Tf` の名前 */
  fontName: string;
  /** その名前がストリームの `/Resources /Font` で指す参照（`12 0 R`） */
  fontRef: string;
  /** そのフォントの `/BaseFont` */
  baseFont: string;
  /** `Tj` を ToUnicode で戻した文字（埋め込みフォントのときだけ意味を持つ） */
  text: string;
}

const baseFontOf = (doc: PDFDocument, ref: unknown): string =>
  ref instanceof PDFRef ? String(doc.context.lookup(ref, PDFDict).get(PDFName.of('BaseFont'))) : '';

function readDrawn(doc: PDFDocument, stream: PDFRawStream): Drawn | undefined {
  const content = streamText(stream);
  const tf = /\/(\S+)\s+[\d.]+\s+Tf/.exec(content);
  const tj = /<([0-9A-Fa-f]*)>\s*Tj/.exec(content);
  if (tf === null || tj === null) return undefined;
  const fontName = tf[1] as string;
  const fonts = stream.dict
    .lookup(PDFName.of('Resources'), PDFDict)
    .lookup(PDFName.of('Font'), PDFDict);
  const fontRef = fonts.get(PDFName.of(fontName));
  const fontDict = fontRef instanceof PDFRef ? doc.context.lookup(fontRef, PDFDict) : undefined;
  const toUnicode = fontDict?.lookupMaybe(PDFName.of('ToUnicode'), PDFRawStream);
  let text = '';
  if (toUnicode !== undefined) {
    const map = toUnicodeMap(streamText(toUnicode));
    text = ((tj[1] as string).match(/.{4}/g) ?? [])
      .map((code) => map.get(Number.parseInt(code, 16)) ?? '\uFFFD')
      .join('');
  }
  return { fontName, fontRef: String(fontRef), baseFont: baseFontOf(doc, fontRef), text };
}

interface FieldState {
  /** Widget の `/AP /N` が描いているもの */
  drawn: Drawn | undefined;
  /** `/DA` の `Tf` の名前 */
  daFont: string | undefined;
}

interface FormState {
  fields: Record<string, FieldState>;
  /** `/AcroForm /DR /Font` の「名前 → 参照」 */
  dr: Record<string, string>;
  /** `/AcroForm /DR /Font` の「名前 → `/BaseFont`」 */
  drBaseFont: Record<string, string>;
}

async function readForm(path: string): Promise<FormState> {
  const doc = await PDFDocument.load(await readFile(path), { updateMetadata: false });
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
  const dr: Record<string, string> = {};
  const drFonts = acro
    .lookupMaybe(PDFName.of('DR'), PDFDict)
    ?.lookupMaybe(PDFName.of('Font'), PDFDict);
  const drBaseFont: Record<string, string> = {};
  for (const [key, value] of drFonts?.entries() ?? []) {
    dr[key.decodeText()] = String(value);
    drBaseFont[key.decodeText()] = baseFontOf(doc, value);
  }

  const fields: Record<string, FieldState> = {};
  for (const field of doc.getForm().getFields()) {
    const widget = field.acroField.getWidgets()[0];
    const normal = widget?.dict
      .lookupMaybe(PDFName.of('AP'), PDFDict)
      ?.lookupMaybe(PDFName.of('N'), PDFRawStream);
    const da = field.acroField.dict.lookupMaybe(PDFName.of('DA'), PDFString)?.decodeText();
    fields[field.getName()] = {
      drawn: normal === undefined ? undefined : readDrawn(doc, normal),
      daFont: da === undefined ? undefined : /\/(\S+)\s+[\d.]+\s+Tf/.exec(da)?.[1],
    };
  }
  return { fields, dr, drBaseFont };
}

/** 焼き込んだあとの、1 ページ目の `/Resources /XObject` の Form XObject が描いている文字 */
async function readBaked(path: string): Promise<string[]> {
  const doc = await PDFDocument.load(await readFile(path), { updateMetadata: false });
  const resources = doc.getPage(0).node.Resources() as PDFDict;
  const xObjects = resources.lookup(PDFName.of('XObject'), PDFDict);
  const out: string[] = [];
  for (const [, value] of xObjects.entries()) {
    const stream = doc.context.lookup(value);
    if (!(stream instanceof PDFRawStream)) continue;
    const drawn = readDrawn(doc, stream);
    if (drawn !== undefined) out.push(drawn.text);
  }
  return out.sort();
}

/**
 * `/DA` の名前が `/DR` にあり、外観ストリームが引くフォントと同じフォントを指す（R-12.7.4.3-7）。
 *
 * 埋め込みフォントは参照（オブジェクト番号）で比べる。標準 14 書体は埋め込まないので、
 * 別のオブジェクトでも `/BaseFont` が同じなら同じ字を描く。
 */
function expectDaResolves(state: FormState, field: string, by: 'ref' | 'baseFont' = 'ref'): void {
  const { drawn, daFont } = state.fields[field] as FieldState;
  expect(daFont, `/DA of ${field} names a font`).toBeDefined();
  expect(drawn?.fontName, `the appearance of ${field} uses the /DA font name`).toBe(daFont);
  if (by === 'ref') {
    expect(state.dr[daFont as string], `/DR resolves /${daFont} to the font drawn`).toBe(
      drawn?.fontRef,
    );
  } else {
    expect(state.drBaseFont[daFont as string], `/DR resolves /${daFont} to the font drawn`).toBe(
      drawn?.baseFont,
    );
  }
}

describe.skipIf(!fontPath)('埋め込みフォントで fill_form を重ねて掛ける（#105）', () => {
  it('同じフィールドに 2 回、違う値を入れると、2 回目の値が描かれる', async () => {
    const input = await makeForm('same.pdf');
    const first = join(dir, 'same-1.pdf');
    const second = join(dir, 'same-2.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: '山田太郎' }, fontPath });
    await fillForm({ inputPath: first, outputPath: second, fields: { a: '東京都港区' }, fontPath });

    const before = await readForm(first);
    const after = await readForm(second);
    expect(before.fields.a?.drawn?.text).toBe('山田太郎');
    expect(after.fields.a?.drawn?.text).toBe('東京都港区');
    // 1 回目のサブセットは 2 回目の字を持たない。別のフォントを、別の名前で引いている
    expect(after.fields.a?.drawn?.fontRef).not.toBe(before.fields.a?.drawn?.fontRef);
    expect(after.fields.a?.drawn?.fontName).not.toBe(before.fields.a?.drawn?.fontName);
    expectDaResolves(after, 'a');
    // 1 回目の名前の値は変えない
    const firstName = before.fields.a?.drawn?.fontName as string;
    expect(after.dr[firstName]).toBe(before.dr[firstName]);
  });

  it('別のフィールドに 2 回に分けて入れても、1 回目の値の表示は変わらない', async () => {
    const input = await makeForm('other.pdf');
    const first = join(dir, 'other-1.pdf');
    const second = join(dir, 'other-2.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: '山田太郎' }, fontPath });
    await fillForm({ inputPath: first, outputPath: second, fields: { b: '東京都港区' }, fontPath });

    const before = await readForm(first);
    const after = await readForm(second);
    expect(after.fields.a?.drawn).toEqual(before.fields.a?.drawn);
    expect(after.fields.a?.daFont).toBe(before.fields.a?.daFont);
    expect(after.fields.a?.drawn?.text).toBe('山田太郎');
    expect(after.fields.b?.drawn?.text).toBe('東京都港区');
    expectDaResolves(after, 'a');
    expectDaResolves(after, 'b');
  });

  it('2 回 fill_form したあとに flatten_form しても、入れた値が焼き込まれる', async () => {
    const input = await makeForm('flat.pdf');
    const first = join(dir, 'flat-1.pdf');
    const second = join(dir, 'flat-2.pdf');
    const flat = join(dir, 'flat-3.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: '山田太郎' }, fontPath });
    await fillForm({ inputPath: first, outputPath: second, fields: { b: '東京都港区' }, fontPath });
    await flattenFormTool({ inputPath: second, outputPath: flat, fontPath });

    expect(await readBaked(flat)).toEqual(['山田太郎', '東京都港区'].sort());
  });

  it('同じフィールドに 2 回入れたあとに flatten_form すると、2 回目の値が焼き込まれる', async () => {
    const input = await makeForm('flat-same.pdf');
    const first = join(dir, 'flat-same-1.pdf');
    const second = join(dir, 'flat-same-2.pdf');
    const flat = join(dir, 'flat-same-3.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: '山田太郎' }, fontPath });
    await fillForm({ inputPath: first, outputPath: second, fields: { a: '東京都港区' }, fontPath });
    await flattenFormTool({ inputPath: second, outputPath: flat, fontPath });

    // `b` は空のまま焼き込まれる（空の `Tj`）
    expect(await readBaked(flat)).toEqual(['', '東京都港区']);
  });

  it('3 回目の記入でも、どのフィールドも入れた値で描かれ、/DA は /DR から同じフォントを引く', async () => {
    const input = await makeForm('third.pdf');
    const first = join(dir, 'third-1.pdf');
    const second = join(dir, 'third-2.pdf');
    const third = join(dir, 'third-3.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: '山田太郎' }, fontPath });
    await fillForm({ inputPath: first, outputPath: second, fields: { a: '東京都港区' }, fontPath });
    await fillForm({
      inputPath: second,
      outputPath: third,
      fields: { a: '大阪府', b: '北海道' },
      fontPath,
    });

    const after = await readForm(third);
    expect(after.fields.a?.drawn?.text).toBe('大阪府');
    expect(after.fields.b?.drawn?.text).toBe('北海道');
    expectDaResolves(after, 'a');
    expectDaResolves(after, 'b');
  });

  it('標準フォントで入れたフィールドに日本語を入れ直しても、ほかのフィールドの標準フォントは変わらない', async () => {
    const input = await makeForm('mixed.pdf');
    const first = join(dir, 'mixed-1.pdf');
    const second = join(dir, 'mixed-2.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: 'Hello', b: 'World' } });
    await fillForm({ inputPath: first, outputPath: second, fields: { a: '山田太郎' }, fontPath });

    const before = await readForm(first);
    const after = await readForm(second);
    expect(after.fields.a?.drawn?.text).toBe('山田太郎');
    expect(after.fields.b?.drawn).toEqual(before.fields.b?.drawn);
    expectDaResolves(after, 'a');
    expectDaResolves(after, 'b', 'baseFont');
  });
});

describe('標準フォントで fill_form を重ねて掛ける（#105）', () => {
  it('同じ標準フォントなら、記入を繰り返しても名前を増やさない', async () => {
    const input = await makeForm('std.pdf');
    const first = join(dir, 'std-1.pdf');
    const second = join(dir, 'std-2.pdf');
    await fillForm({ inputPath: input, outputPath: first, fields: { a: 'Hello' } });
    await fillForm({ inputPath: first, outputPath: second, fields: { a: 'World', b: 'x' } });

    const before = await readForm(first);
    const after = await readForm(second);
    expect(Object.keys(after.dr)).toEqual(Object.keys(before.dr));
    expect(after.fields.a?.drawn?.fontName).toBe('Helvetica');
    expect(after.fields.b?.drawn?.fontName).toBe('Helvetica');
    expectDaResolves(after, 'a', 'baseFont');
    expectDaResolves(after, 'b', 'baseFont');
  });

  it('入力の /DR が同じ名前で別のフォントを持っていれば、その名前は使わず、値も変えない', async () => {
    // `/Helvetica` という名前が Courier を指す入力。同名を残すと、writer の文字列が Courier で描かれる
    let courierRef = '';
    const input = await makeForm('clash.pdf', async (doc) => {
      const courier = await doc.embedFont(StandardFonts.Courier);
      courierRef = String(courier.ref);
      const acro = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
      acro.set(
        PDFName.of('DR'),
        doc.context.obj({ Font: doc.context.obj({ Helvetica: courier.ref }) }),
      );
    });
    const output = join(dir, 'clash-1.pdf');
    await fillForm({ inputPath: input, outputPath: output, fields: { a: 'Hello' } });

    const after = await readForm(output);
    expect(after.dr.Helvetica).toBe(courierRef);
    expect(after.fields.a?.drawn?.fontName).toBe('Helvetica-2');
    expect(after.fields.a?.drawn?.fontRef).not.toBe(courierRef);
    expectDaResolves(after, 'a');
  });
});
