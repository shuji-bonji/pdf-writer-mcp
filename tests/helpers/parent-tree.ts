/**
 * 構造の親ツリー（ISO 32000-2 §14.7.5.4）の検体を作る関数と、出力を読み戻す関数 —— テスト専用。
 *
 * **なぜ組み替えて作るか。** このサーバーが作るタグ付きの文書の親ツリーは、根が `/Nums` を持つ形
 * だけである。`/Kids` の形（§7.9.7 Table 37）は、大きな文書を別の作り手が書いたときに現れる
 * （S1000D Issue 4.2 は節 429・深さ 2）。normativepdf のコーパス 2,914 件にも 0 件なので、
 * 手で組まない限り、この形は一度もテストを通らない（#41 が 0.31.1 まで残った理由）。
 *
 * **項目は変えない。** 組み替えるのは木の形だけで、鍵と値は入力のままにする。出力の項目を
 * 入力と比べるテストが、組み替えのせいで通ったり落ちたりしないようにするためである。
 *
 * **読み戻しは pdf-lib で行う。** src は normativepdf で木を読む。同じ実装で読み戻すと、
 * 読み方の誤りが書く側と読む側で打ち消し合う（GUARDS T-2）。
 */

import { type CosObject, type CosRef, dictGet, dictGetRaw, PdfDocumentEditor } from 'normativepdf';
import { PDFArray, PDFDict, type PDFDocument, PDFName, PDFNumber, PDFRef } from 'pdf-lib';

const int = (value: number): CosObject => ({ kind: 'integer', value });
const arr = (items: CosObject[]): CosObject => ({ kind: 'array', items });
const dict = (entries: [string, CosObject][]): CosObject => ({
  kind: 'dict',
  entries: new Map(entries),
});

export interface ReshapeOptions {
  /** 葉 1 つに入れる項目の数。既定は 2 */
  readonly leafSize?: number;
  /** `/ParentTreeNextKey`。`null` で消す。数ならその値にする。省くと入力のまま */
  readonly nextKey?: number | null;
  /** 最初の葉の `/Limits` の上限を、実際の鍵より大きくする（R-7.9.6-15 に反する形） */
  readonly breakLimits?: boolean;
  /** 最後の葉の `/Limits` を、その葉のどの鍵も入らない範囲にする（`/Limits` に従うと、その葉の鍵が引けない形） */
  readonly hideLastLeaf?: boolean;
  /** `/Kids` の形にせず、根の `/Nums` のままにする（`nextKey` だけを変えたいとき） */
  readonly keepFlat?: boolean;
}

/**
 * タグ付きの文書の親ツリーを、根 → 中間の節 → 葉の形（深さ 2）に組み替えたバイト列を返す。
 * 根のオブジェクトの番号は変えない。
 */
export async function reshapeParentTree(
  bytes: Uint8Array,
  options: ReshapeOptions = {},
): Promise<Uint8Array> {
  const editor = await PdfDocumentEditor.open(bytes);
  const catalog = await editor.getCatalog();
  if (catalog.kind !== 'dict') throw new Error('no catalog');
  const structRootRef = dictGetRaw(catalog, 'StructTreeRoot');
  if (structRootRef?.kind !== 'ref')
    throw new Error('the fixture needs an indirect /StructTreeRoot');
  const structRoot = await editor.resolve(structRootRef);
  if (structRoot.kind !== 'dict') throw new Error('no structure tree root');
  const treeRef = dictGetRaw(structRoot, 'ParentTree');
  if (treeRef?.kind !== 'ref') throw new Error('the fixture needs an indirect /ParentTree');
  const tree = await editor.resolve(treeRef);
  if (tree.kind !== 'dict') throw new Error('no parent tree');
  const nums = await editor.resolve(dictGet(tree, 'Nums') ?? { kind: 'null' });
  if (nums.kind !== 'array')
    throw new Error('the fixture needs a parent tree with /Nums in its root');

  const pairs: { key: number; value: CosObject }[] = [];
  for (let i = 0; i + 1 < nums.items.length; i += 2) {
    const key = nums.items[i] as CosObject;
    if (key.kind !== 'integer') throw new Error('a parent tree key is not an integer');
    pairs.push({ key: key.value, value: nums.items[i + 1] as CosObject });
  }

  if (options.keepFlat !== true) {
    const leafSize = options.leafSize ?? 2;
    const leaves: { ref: CosRef; lo: number; hi: number }[] = [];
    for (let i = 0; i < pairs.length; i += leafSize) {
      const slice = pairs.slice(i, i + leafSize);
      const lo = (slice[0] as { key: number }).key;
      const hi = (slice[slice.length - 1] as { key: number }).key;
      const statedHi = options.breakLimits === true && i === 0 ? hi + 100 : hi;
      const hidden = options.hideLastLeaf === true && i + leafSize >= pairs.length;
      const ref = await editor.allocate(
        dict([
          ['Limits', arr(hidden ? [int(hi + 1000), int(hi + 1000)] : [int(lo), int(statedHi)])],
          ['Nums', arr(slice.flatMap((p) => [int(p.key), p.value]))],
        ]),
      );
      leaves.push({ ref, lo, hi });
    }
    const middles: CosRef[] = [];
    for (let i = 0; i < leaves.length; i += 2) {
      const slice = leaves.slice(i, i + 2);
      const lo = (slice[0] as { lo: number }).lo;
      const hi = (slice[slice.length - 1] as { hi: number }).hi;
      middles.push(
        await editor.allocate(
          dict([
            [
              'Limits',
              arr([int(lo), int(options.breakLimits === true && i === 0 ? hi + 100 : hi)]),
            ],
            ['Kids', arr(slice.map((leaf) => leaf.ref))],
          ]),
        ),
      );
    }
    editor.set(treeRef.objectNumber, dict([['Kids', arr(middles)]]), treeRef.generationNumber);
  }

  if (options.nextKey !== undefined) {
    const entries = new Map(structRoot.entries);
    if (options.nextKey === null) entries.delete('ParentTreeNextKey');
    else entries.set('ParentTreeNextKey', int(options.nextKey));
    editor.set(
      structRootRef.objectNumber,
      { kind: 'dict', entries },
      structRootRef.generationNumber,
    );
  }
  return editor.save();
}

export interface ReadParentTree {
  /** 根のオブジェクト（`12 0 R` の形） */
  readonly root: string;
  /** 根の辞書の鍵 */
  readonly rootKeys: string[];
  /** 節の数（根を含む） */
  readonly nodes: number;
  /** 項目。値は書かれているままの形を文字にしたもの（`34 0 R` や `[ 5 0 R 6 0 R ]`） */
  readonly entries: { key: number; value: string }[];
  readonly nextKey: number | undefined;
  /** `/Limits` が下の鍵と合わない節の数 */
  readonly badLimits: number;
}

/** 出力の親ツリーを、pdf-lib で `/Kids` を降りて読む。 */
export function readParentTreeWithPdfLib(doc: PDFDocument): ReadParentTree {
  const structRoot = doc.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
  const rootRaw = structRoot.get(PDFName.of('ParentTree'));
  const rootDict = structRoot.lookup(PDFName.of('ParentTree'), PDFDict);
  const entries: { key: number; value: string }[] = [];
  let nodes = 0;
  let badLimits = 0;
  const visit = (node: PDFDict, isRoot: boolean): { lo: number; hi: number } | undefined => {
    nodes += 1;
    let lo: number | undefined;
    let hi: number | undefined;
    const see = (a: number, b: number): void => {
      lo = lo === undefined ? a : Math.min(lo, a);
      hi = hi === undefined ? b : Math.max(hi, b);
    };
    const nums = node.lookup(PDFName.of('Nums'));
    if (nums instanceof PDFArray) {
      for (let i = 0; i + 1 < nums.size(); i += 2) {
        const key = (nums.lookup(i) as PDFNumber).asNumber();
        entries.push({ key, value: String(nums.get(i + 1)) });
        see(key, key);
      }
    }
    const kids = node.lookup(PDFName.of('Kids'));
    if (kids instanceof PDFArray) {
      for (let i = 0; i < kids.size(); i += 1) {
        const below = visit(kids.lookup(i, PDFDict), false);
        if (below !== undefined) see(below.lo, below.hi);
      }
    }
    const limits = node.lookup(PDFName.of('Limits'));
    if (limits instanceof PDFArray) {
      const a = (limits.lookup(0) as PDFNumber).asNumber();
      const b = (limits.lookup(1) as PDFNumber).asNumber();
      if (isRoot || a !== lo || b !== hi) badLimits += 1;
    } else if (!isRoot) {
      badLimits += 1;
    }
    return lo === undefined || hi === undefined ? undefined : { lo, hi };
  };
  visit(rootDict, true);
  const next = structRoot.lookup(PDFName.of('ParentTreeNextKey'));
  return {
    root:
      rootRaw instanceof PDFRef
        ? `${rootRaw.objectNumber} ${rootRaw.generationNumber} R`
        : 'direct',
    rootKeys: rootDict.keys().map((k) => k.decodeText()),
    nodes,
    entries,
    nextKey: next instanceof PDFNumber ? next.asNumber() : undefined,
    badLimits,
  };
}
