/**
 * 構造の親ツリー（ISO 32000-2 §14.7.5.4）を、木の形にかかわらず読み書きする（#41）。
 *
 * 0.31.1 までの `add_annotation`・`tag_form_fields` は、数の木（§7.9.7）の根の `/Nums` しか
 * 読まず、`/Kids` の形の親ツリーを、足した項目 1 つだけの木に置き換えていた。S1000D Issue 4.2 で
 * 12,895 項目が 1 項目になり、警告は出ず、`qpdf --check` も veraPDF の合否も変わらなかった。
 *
 * 検体は `helpers/parent-tree.ts` が、このサーバーの作ったタグ付きの文書の親ツリーを
 * 組み替えて作る（項目は変えない）。読み戻しは pdf-lib で行う。
 */

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, StandardFonts } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { PdfWriterError } from '../src/errors.js';
import {
  handleAddAnnotation,
  handleAddBookmarks,
  handleCreateTextPdf,
  handleFlattenForm,
  handleTagFormFields,
} from '../src/tools/handlers.js';
import {
  type ReadParentTree,
  type ReshapeOptions,
  readParentTreeWithPdfLib,
  reshapeParentTree,
} from './helpers/parent-tree.js';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'writer-parent-tree-'));
});

const RECT = { x1: 20, y1: 20, x2: 60, y2: 40 };
/**
 * 5 ページになる本文（ASCII。標準フォントで書けるので TEST_FONT_PATH が要らない）。
 * 段落を 1 行ずつに分ける。1 つの段落が続くだけだと、2 ページ目以降に「そのページから始まる
 * 構造要素」が無く、しおりの行き先にする要素を選べない（§12.3.2.3）。
 */
const FIVE_PAGES = Array.from({ length: 145 }, (_, i) => `Paragraph ${i + 1} of the fixture.`).join(
  '\n\n',
);

const load = async (path: string): Promise<PDFDocument> =>
  PDFDocument.load(readFileSync(path), { updateMetadata: false });
const tree = async (path: string): Promise<ReadParentTree> =>
  readParentTreeWithPdfLib(await load(path));

/** タグ付きの 5 ページの文書（親ツリーは根の `/Nums` に鍵 0〜4） */
async function taggedBase(name: string, pdfua2 = false): Promise<string> {
  const path = join(dir, name);
  await handleCreateTextPdf({
    text: FIVE_PAGES,
    title: 'Parent tree fixture',
    tagged: true,
    lang: 'en',
    ...(pdfua2 ? { pdfVersion: '2.0' } : {}),
    outputPath: path,
  });
  return path;
}

/** 親ツリーを組み替えた検体を書き、そのパスを返す */
async function reshaped(
  source: string,
  name: string,
  options: ReshapeOptions = {},
): Promise<string> {
  const path = join(dir, name);
  writeFileSync(path, await reshapeParentTree(readFileSync(source), options));
  return path;
}

/** タグ付きの文書に、タグの付いていないウィジェットを 2 つ足す */
async function withTwoWidgets(source: string, name: string): Promise<string> {
  const doc = await load(source);
  const page = doc.getPage(0);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const field = form.createTextField('user.name');
  field.setText('Taro');
  field.addToPage(page, { x: 50, y: 200, width: 200, height: 24, font });
  form.createCheckBox('agree').addToPage(page, { x: 50, y: 150, width: 16, height: 16 });
  const path = join(dir, name);
  writeFileSync(path, await doc.save({ useObjectStreams: false }));
  return path;
}

/** 1 ページ目の注釈の `/StructParent`（無いものは除く） */
function structParents(doc: PDFDocument): number[] {
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'));
  const out: number[] = [];
  if (!(annots instanceof PDFArray)) return out;
  for (let i = 0; i < annots.size(); i += 1) {
    const annot = annots.lookup(i);
    const key = annot instanceof PDFDict ? annot.lookup(PDFName.of('StructParent')) : undefined;
    if (key instanceof PDFNumber) out.push(key.asNumber());
  }
  return out;
}

/** 構造木にある `/S` がこの名前の要素の数 */
function countElements(doc: PDFDocument, tag: string): number {
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
  const seen = new Set<PDFDict>();
  let count = 0;
  const visit = (node: PDFDict): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const s = node.lookup(PDFName.of('S'));
    if (s instanceof PDFName && s.decodeText() === tag) count += 1;
    const k = node.lookup(PDFName.of('K'));
    const kids = k instanceof PDFArray ? k.asArray().map((_, i) => k.lookup(i)) : [k];
    for (const kid of kids) if (kid instanceof PDFDict) visit(kid);
  };
  visit(root);
  return count;
}

const refusal = async (work: Promise<unknown>): Promise<PdfWriterError> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof PdfWriterError) return error;
    throw error;
  }
  throw new Error('expected PdfWriterError, and nothing was thrown');
};

describe('SPEC-WRITER-STRUCT-PARENT-TREE-001 構造木に要素を足すツールは、親ツリーの形にかかわらず、すでにある項目を残す', () => {
  it('SPEC-WRITER-STRUCT-PARENT-TREE-001 Kids の形の親ツリーを持つ文書に注釈を足すと、項目が 1 つ増えるだけ', async () => {
    const input = await reshaped(await taggedBase('kids-base.pdf'), 'kids.pdf');
    const before = await tree(input);
    expect(before.rootKeys).toEqual(['Kids']);
    expect(before.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4]);

    const outputPath = join(dir, 'kids-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      outputPath,
    });
    const after = await tree(outputPath);
    expect(after.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(after.entries.slice(0, 5)).toEqual(before.entries);
    expect(after.root).toBe(before.root);
    expect(after.rootKeys).toEqual(['Kids']);
    expect(after.nodes).toBe(before.nodes);
    expect(after.badLimits).toBe(0);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-001 Nums の形の親ツリーを持つ文書に注釈を足すと、項目が 1 つ増えるだけ', async () => {
    const input = await taggedBase('nums.pdf');
    const before = await tree(input);
    expect(before.rootKeys).toEqual(['Nums']);
    const outputPath = join(dir, 'nums-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      outputPath,
    });
    const after = await tree(outputPath);
    expect(after.entries).toHaveLength(before.entries.length + 1);
    expect(after.entries.slice(0, before.entries.length)).toEqual(before.entries);
    expect(after.rootKeys).toEqual(['Nums']);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-001 Kids の形の親ツリーを持つ文書のフォームにタグを付けると、ウィジェットの数だけ項目が増える', async () => {
    const withForm = await withTwoWidgets(await taggedBase('form-base.pdf'), 'form-flat.pdf');
    const input = await reshaped(withForm, 'form-kids.pdf');
    const before = await tree(input);
    const outputPath = join(dir, 'form-kids-out.pdf');
    await handleTagFormFields({ inputPath: input, outputPath });
    const after = await tree(outputPath);
    expect(after.entries).toHaveLength(before.entries.length + 2);
    expect(after.entries.slice(0, before.entries.length)).toEqual(before.entries);
    expect(after.rootKeys).toEqual(['Kids']);
    expect(after.badLimits).toBe(0);
  });
});

describe('SPEC-WRITER-STRUCT-PARENT-TREE-002 足す項目の鍵は ParentTreeNextKey から払い出し、対象の StructParent と一致させる', () => {
  it('SPEC-WRITER-STRUCT-PARENT-TREE-002 ParentTreeNextKey が無く Kids の形の文書で、すでにある鍵と重ならない鍵を使う', async () => {
    const input = await reshaped(await taggedBase('nokey-base.pdf'), 'nokey.pdf', {
      nextKey: null,
    });
    expect((await tree(input)).nextKey).toBeUndefined();
    const outputPath = join(dir, 'nokey-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      outputPath,
    });
    const doc = await load(outputPath);
    const after = readParentTreeWithPdfLib(doc);
    expect(structParents(doc)).toEqual([5]);
    expect(after.nextKey).toBe(6);
    // 鍵 5 の値は、足した注釈を OBJR で指す Annot 要素
    const value = after.entries.find((e) => e.key === 5)?.value ?? '';
    const [objectNumber, generation] = value.split(' ').map(Number);
    const element = doc.context.lookup(PDFRef.of(objectNumber as number, generation), PDFDict);
    expect((element.lookup(PDFName.of('S')) as PDFName).decodeText()).toBe('Annot');
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-002 注釈を 2 回足すと、鍵が 1 ずつ進む', async () => {
    const input = await reshaped(await taggedBase('twice-base.pdf'), 'twice.pdf');
    const mid = join(dir, 'twice-1.pdf');
    const outputPath = join(dir, 'twice-2.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'one',
      outputPath: mid,
    });
    await handleAddAnnotation({
      inputPath: mid,
      page: 1,
      type: 'square',
      rect: { x1: 80, y1: 20, x2: 120, y2: 40 },
      alt: 'two',
      outputPath,
    });
    const doc = await load(outputPath);
    const after = readParentTreeWithPdfLib(doc);
    expect(structParents(doc).sort((a, b) => a - b)).toEqual([5, 6]);
    expect(after.nextKey).toBe(7);
    expect(after.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(after.badLimits).toBe(0);
  });
});

describe('SPEC-WRITER-STRUCT-PARENT-TREE-003 親ツリーが条文に合わない文書では、構造木に書かずに断る', () => {
  it('SPEC-WRITER-STRUCT-PARENT-TREE-003 ParentTreeNextKey が最大の鍵以下の文書に注釈を足そうとすると INVALID_PDF', async () => {
    const input = await reshaped(await taggedBase('lowkey-base.pdf'), 'lowkey.pdf', {
      keepFlat: true,
      nextKey: 3,
    });
    const outputPath = join(dir, 'lowkey-out.pdf');
    const error = await refusal(
      handleAddAnnotation({
        inputPath: input,
        page: 1,
        type: 'square',
        rect: RECT,
        alt: 'box',
        outputPath,
      }),
    );
    expect(error.code).toBe('INVALID_PDF');
    expect(error.message).toMatch(/parent tree/i);
    expect(error.options.detail?.reason).toBe('PARENT_TREE');
    expect(error.options.detail?.anomalies).toContain('next-key-not-greater');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-003 Limits が下の鍵と合わない親ツリーの文書に注釈を足そうとすると INVALID_PDF', async () => {
    const input = await reshaped(await taggedBase('limits-base.pdf'), 'limits.pdf', {
      breakLimits: true,
    });
    expect((await tree(input)).badLimits).toBeGreaterThan(0);
    const outputPath = join(dir, 'limits-out.pdf');
    const error = await refusal(
      handleAddAnnotation({
        inputPath: input,
        page: 1,
        type: 'square',
        rect: RECT,
        alt: 'box',
        outputPath,
      }),
    );
    expect(error.code).toBe('INVALID_PDF');
    expect(error.options.detail?.anomalies).toContain('limits-mismatch');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-003 Limits が合わない親ツリーの文書のフォームは、タグ付けも焼き込みも断る', async () => {
    const withForm = await withTwoWidgets(
      await taggedBase('bad-form-base.pdf'),
      'bad-form-flat.pdf',
    );
    const tagged = join(dir, 'bad-form-tagged.pdf');
    await handleTagFormFields({ inputPath: withForm, outputPath: tagged });
    const broken = await reshaped(tagged, 'bad-form-broken.pdf', { breakLimits: true });
    const flattenOut = join(dir, 'bad-form-flatten-out.pdf');
    const flatten = await refusal(
      handleFlattenForm({ inputPath: broken, outputPath: flattenOut, allowBreakingTags: true }),
    );
    expect(flatten.code).toBe('INVALID_PDF');
    expect(flatten.options.detail?.reason).toBe('PARENT_TREE');
    expect(existsSync(flattenOut)).toBe(false);

    const untagged = await reshaped(withForm, 'bad-form-untagged.pdf', { breakLimits: true });
    const tagOut = join(dir, 'bad-form-tag-out.pdf');
    const tag = await refusal(handleTagFormFields({ inputPath: untagged, outputPath: tagOut }));
    expect(tag.code).toBe('INVALID_PDF');
    expect(existsSync(tagOut)).toBe(false);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-003 ウィジェットの鍵が Limits に従うと引けない親ツリーでも、焼き込みは黙って進めずに断る', async () => {
    const withForm = await withTwoWidgets(await taggedBase('hidden-base.pdf'), 'hidden-flat.pdf');
    const tagged = join(dir, 'hidden-tagged.pdf');
    await handleTagFormFields({ inputPath: withForm, outputPath: tagged });
    // ウィジェットの鍵 5・6 を持つ最後の葉の /Limits を、どちらの鍵も入らない範囲にする。
    // 鍵を引くだけでは 2 つとも「項目が無い」になり、Form 要素を外さないまま焼き込んでしまう
    const input = await reshaped(tagged, 'hidden-kids.pdf', { leafSize: 5, hideLastLeaf: true });
    const outputPath = join(dir, 'hidden-out.pdf');
    const error = await refusal(
      handleFlattenForm({ inputPath: input, outputPath, allowBreakingTags: true }),
    );
    expect(error.code).toBe('INVALID_PDF');
    expect(error.options.detail?.anomalies).toContain('limits-mismatch');
    expect(existsSync(outputPath)).toBe(false);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-003 タグの無い文書には今までどおり注釈を足せる', async () => {
    const input = join(dir, 'untagged.pdf');
    await handleCreateTextPdf({ text: 'plain', title: 'Untagged', outputPath: input });
    const outputPath = join(dir, 'untagged-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      outputPath,
    });
    const doc = await load(outputPath);
    expect((doc.getPage(0).node.lookup(PDFName.of('Annots')) as PDFArray).size()).toBe(1);
  });
});

describe('SPEC-WRITER-STRUCT-PARENT-TREE-004 フォームを焼き込むときは、親ツリーの形にかかわらず、ウィジェットの項目と Form 要素を外す', () => {
  it('SPEC-WRITER-STRUCT-PARENT-TREE-004 Kids の形の親ツリーを持つ文書のフォームを焼き込むと、ウィジェットの項目だけが無くなる', async () => {
    const withForm = await withTwoWidgets(await taggedBase('flat-base.pdf'), 'flat-form.pdf');
    const tagged = join(dir, 'flat-tagged.pdf');
    await handleTagFormFields({ inputPath: withForm, outputPath: tagged });
    // 項目 7 件（ページ 5 + ウィジェット 2）を、葉 2 件ずつの `/Kids` の形にする。
    // 最後の葉は鍵 6 だけを持つので、焼き込むと葉ごと無くなる
    const input = await reshaped(tagged, 'flat-kids.pdf');
    const before = await tree(input);
    expect(before.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(countElements(await load(input), 'Form')).toBe(2);

    // 鍵 6 だけを持つ最後の葉（根 → 最後の中間の節 → その最後の子）
    const inputDoc = await load(input);
    const middles = inputDoc.catalog
      .lookup(PDFName.of('StructTreeRoot'), PDFDict)
      .lookup(PDFName.of('ParentTree'), PDFDict)
      .lookup(PDFName.of('Kids'), PDFArray);
    const lastLeaves = middles
      .lookup(middles.size() - 1, PDFDict)
      .lookup(PDFName.of('Kids'), PDFArray);
    const lastLeaf = lastLeaves.get(lastLeaves.size() - 1) as PDFRef;
    expect(inputDoc.context.lookup(lastLeaf)).toBeInstanceOf(PDFDict);

    const outputPath = join(dir, 'flat-out.pdf');
    await handleFlattenForm({ inputPath: input, outputPath, allowBreakingTags: true });
    const doc = await load(outputPath);
    const after = readParentTreeWithPdfLib(doc);
    expect(after.entries).toEqual(before.entries.slice(0, 5));
    expect(after.nextKey).toBe(before.nextKey);
    expect(after.badLimits).toBe(0);
    expect(after.nodes).toBeLessThan(before.nodes);
    expect(countElements(doc, 'Form')).toBe(0);
    // 項目が無くなった葉は、親の /Kids から外れるだけでなく、オブジェクトも消える
    expect(doc.context.lookup(lastLeaf)).toBeUndefined();
  });
});

describe('親ツリーに足すときに変えないこと（仕様 ID の無い回帰）', () => {
  it('親ツリーの無いタグ付きの文書には、間接オブジェクトの親ツリーを置いて 1 項目を足す', async () => {
    const base = await load(await taggedBase('nopt-base.pdf'));
    const structRoot = base.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
    structRoot.delete(PDFName.of('ParentTree'));
    structRoot.delete(PDFName.of('ParentTreeNextKey'));
    const input = join(dir, 'nopt.pdf');
    writeFileSync(input, await base.save({ useObjectStreams: false }));
    const outputPath = join(dir, 'nopt-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      outputPath,
    });
    const doc = await load(outputPath);
    const after = readParentTreeWithPdfLib(doc);
    expect(after.root).not.toBe('direct');
    expect(after.entries.map((e) => e.key)).toEqual([0]);
    expect(after.nextKey).toBe(1);
    expect(structParents(doc)).toEqual([0]);
  });

  it('増分更新（preserveSignatures）でも、Kids の形の親ツリーに 1 項目を足し、元のバイト列を変えない', async () => {
    const input = await reshaped(await taggedBase('inc-base.pdf'), 'inc-kids.pdf');
    const outputPath = join(dir, 'inc-out.pdf');
    const result = await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      preserveSignatures: true,
      outputPath,
    });
    expect(result.incremental).toBe(true);
    const before = readFileSync(input);
    const after = readFileSync(outputPath);
    expect(Buffer.compare(after.subarray(0, before.length), before)).toBe(0);
    const read = await tree(outputPath);
    expect(read.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(read.rootKeys).toEqual(['Kids']);
    expect(read.badLimits).toBe(0);
  });

  it('構造木の根の直下に要素が無い文書では、根の /K に足し、親ツリーにも 1 項目を足す', async () => {
    const base = await load(await reshaped(await taggedBase('rootk-base.pdf'), 'rootk-kids.pdf'));
    base.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict).delete(PDFName.of('K'));
    const input = join(dir, 'rootk.pdf');
    writeFileSync(input, await base.save({ useObjectStreams: false }));
    const outputPath = join(dir, 'rootk-out.pdf');
    await handleAddAnnotation({
      inputPath: input,
      page: 1,
      type: 'square',
      rect: RECT,
      alt: 'box',
      outputPath,
    });
    const doc = await load(outputPath);
    const structRoot = doc.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
    const kid = structRoot.lookup(PDFName.of('K'), PDFDict);
    expect((kid.lookup(PDFName.of('S')) as PDFName).decodeText()).toBe('Annot');
    const after = readParentTreeWithPdfLib(doc);
    expect(after.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(after.nextKey).toBe(6);
    expect(after.rootKeys).toEqual(['Kids']);
  });
});

describe('SPEC-WRITER-STRUCT-PARENT-TREE-005 しおりの行き先にする構造要素は、親ツリーを Limits に従って引いて選ぶ', () => {
  const firstItem = (doc: PDFDocument): PDFDict =>
    doc.catalog.lookup(PDFName.of('Outlines'), PDFDict).lookup(PDFName.of('First'), PDFDict);

  it('SPEC-WRITER-STRUCT-PARENT-TREE-005 Kids の形の親ツリーを持つ PDF/UA-2 の文書で、しおりが構造要素を指す', async () => {
    const input = await reshaped(await taggedBase('bm-base.pdf', true), 'bm-kids.pdf');
    const outputPath = join(dir, 'bm-kids-out.pdf');
    await handleAddBookmarks({
      inputPath: input,
      bookmarks: [{ title: 'Third', page: 3 }],
      outputPath,
    });
    const doc = await load(outputPath);
    const action = firstItem(doc).lookup(PDFName.of('A'), PDFDict);
    const element = doc.context.lookup(action.lookup(PDFName.of('SD'), PDFArray).get(0), PDFDict);
    expect((element.get(PDFName.of('Type')) as PDFName).decodeText()).toBe('StructElem');
    expect(element.get(PDFName.of('Pg'))).toEqual(doc.getPage(2).ref);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-005 ページの鍵が親ツリーに無い文書では、しおりはページを指す', async () => {
    const base = await load(
      await reshaped(await taggedBase('bm-miss-base.pdf', true), 'bm-miss-kids.pdf'),
    );
    base.getPage(2).node.set(PDFName.of('StructParents'), PDFNumber.of(99));
    const input = join(dir, 'bm-miss.pdf');
    writeFileSync(input, await base.save({ useObjectStreams: false }));
    const outputPath = join(dir, 'bm-miss-out.pdf');
    await handleAddBookmarks({
      inputPath: input,
      bookmarks: [{ title: 'Third', page: 3 }],
      outputPath,
    });
    const doc = await load(outputPath);
    const item = firstItem(doc);
    expect(item.has(PDFName.of('A'))).toBe(false);
    expect(item.lookup(PDFName.of('Dest'), PDFArray).get(0)).toEqual(doc.getPage(2).ref);
  });

  it('SPEC-WRITER-STRUCT-PARENT-TREE-005 Limits の範囲に鍵が入らない親ツリーでは、エラーにせずページを指す', async () => {
    const base = await load(
      await reshaped(await taggedBase('bm-lim-base.pdf', true), 'bm-lim-kids.pdf'),
    );
    // 鍵 2 を持つ葉の /Limits を [3 3] に書き換える。項目はあるが、/Limits に従うと引けない
    const parent = readParentTreeWithPdfLib(base);
    expect(parent.entries.map((e) => e.key)).toContain(2);
    const structRoot = base.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
    const middle = structRoot
      .lookup(PDFName.of('ParentTree'), PDFDict)
      .lookup(PDFName.of('Kids'), PDFArray)
      .lookup(0, PDFDict);
    const leaf = middle.lookup(PDFName.of('Kids'), PDFArray).lookup(1, PDFDict);
    leaf.set(PDFName.of('Limits'), base.context.obj([3, 3]));
    const input = join(dir, 'bm-lim.pdf');
    writeFileSync(input, await base.save({ useObjectStreams: false }));
    const outputPath = join(dir, 'bm-lim-out.pdf');
    await handleAddBookmarks({
      inputPath: input,
      bookmarks: [{ title: 'Third', page: 3 }],
      outputPath,
    });
    const item = firstItem(await load(outputPath));
    expect(item.has(PDFName.of('A'))).toBe(false);
    expect(item.has(PDFName.of('Dest'))).toBe(true);
  });
});
