/**
 * 添付の名前の木（ISO 32000-2 §7.9.6。`/Names` の `/EmbeddedFiles`）の検体を作る関数と、
 * 出力を読み戻す関数 —— テスト専用。
 *
 * **なぜ組み替えて作るか。** このサーバーが書く添付の名前の木は、根が `/Names` を持つ形だけ
 * である。根が `/Kids` を持つ形（Table 36）は、別の作り手が書いた文書に現れる。0.32.0 までの
 * `attach_file` は根の `/Names` しか読まず、`/Kids` の形の文書で、根に `/Names` を足していた。
 * テストの検体が全部このサーバーの出力だったので、この形は一度もテストを通らなかった。
 *
 * **項目は変えない。** 組み替えるのは木の形と、頼まれたときの鍵の並び・鍵のバイト列だけである。
 *
 * **読み戻しは pdf-lib で行う。** src は normativepdf で木を読む。同じ実装で読み戻すと、
 * 読み方の誤りが書く側と読む側で打ち消し合う（GUARDS T-2）。
 */

import { type CosObject, dictGet, dictGetRaw, PdfDocumentEditor } from 'normativepdf';
import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
} from 'pdf-lib';

const arr = (items: CosObject[]): CosObject => ({ kind: 'array', items });
const dict = (entries: [string, CosObject][]): CosObject => ({
  kind: 'dict',
  entries: new Map(entries),
});

export type EmbeddedFilesShape =
  /** 根 `/Kids` → 葉 1 つ（`/Limits`・`/Names`）。根は間接オブジェクト */
  | 'kids'
  /** `kids` と同じ形で、根を `/Names` 辞書の中に直接書く */
  | 'kids-direct-root'
  /** 根が `/Kids` と `/Names` の両方を持つ（0.32.0 までが書いていた形）。最初の項目が葉、残りが根 */
  | 'kids-and-names'
  /** 根の `/Names` の項目を逆の順にする */
  | 'reversed'
  /** `/EmbeddedFiles` を空の辞書にする */
  | 'empty';

export interface ReshapeEmbeddedFilesOptions {
  readonly shape?: EmbeddedFilesShape;
  /** n 番目（0 始まり）の鍵を、このバイト列の文字列に置き換える */
  readonly rekey?: { readonly index: number; readonly bytes: Uint8Array };
  /** catalog の `/Names` を間接オブジェクトにする（このサーバーの出力では catalog の中に直接ある） */
  readonly indirectNames?: boolean;
}

/** 根の `/Names` に項目を持つ添付の名前の木を、指定の形に組み替えたバイト列を返す。 */
export async function reshapeEmbeddedFiles(
  bytes: Uint8Array,
  options: ReshapeEmbeddedFilesOptions,
): Promise<Uint8Array> {
  const editor = await PdfDocumentEditor.open(bytes);
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw?.kind !== 'ref') throw new Error('the fixture needs an indirect catalog');
  const catalog = await editor.getCatalog();
  if (catalog.kind !== 'dict') throw new Error('no catalog');
  const names = await editor.resolve(dictGet(catalog, 'Names') ?? { kind: 'null' });
  if (names.kind !== 'dict') throw new Error('the fixture needs /Names');
  const ef = await editor.resolve(dictGet(names, 'EmbeddedFiles') ?? { kind: 'null' });
  if (ef.kind !== 'dict') throw new Error('the fixture needs /EmbeddedFiles');
  const flat = await editor.resolve(dictGet(ef, 'Names') ?? { kind: 'null' });
  if (flat.kind !== 'array') throw new Error('the fixture needs a root with /Names');

  let pairs: [CosObject, CosObject][] = [];
  for (let i = 0; i + 1 < flat.items.length; i += 2) {
    pairs.push([flat.items[i] as CosObject, flat.items[i + 1] as CosObject]);
  }
  if (options.rekey !== undefined) {
    const target = pairs[options.rekey.index];
    if (target === undefined) throw new Error('rekey: no such pair');
    target[0] = { kind: 'string', bytes: options.rekey.bytes, form: 'hex' };
  }

  const leafOf = async (held: [CosObject, CosObject][]): Promise<CosObject> => {
    const first = held[0];
    const last = held[held.length - 1];
    if (first === undefined || last === undefined) throw new Error('a leaf needs a pair');
    return editor.allocate(
      dict([
        ['Limits', arr([first[0], last[0]])],
        ['Names', arr(held.flat())],
      ]),
    );
  };

  let root: CosObject;
  switch (options.shape) {
    case 'kids':
      root = await editor.allocate(dict([['Kids', arr([await leafOf(pairs)])]]));
      break;
    case 'kids-direct-root':
      root = dict([['Kids', arr([await leafOf(pairs)])]]);
      break;
    case 'kids-and-names':
      root = dict([
        ['Kids', arr([await leafOf(pairs.slice(0, 1))])],
        ['Names', arr(pairs.slice(1).flat())],
      ]);
      break;
    case 'reversed':
      pairs = [...pairs].reverse();
      root = dict([['Names', arr(pairs.flat())]]);
      break;
    case 'empty':
      root = dict([]);
      break;
    default:
      root = dict([['Names', arr(pairs.flat())]]);
  }

  const namesEntries = new Map(names.entries);
  namesEntries.set('EmbeddedFiles', root);
  const catalogEntries = new Map(catalog.entries);
  const namesValue: CosObject = { kind: 'dict', entries: namesEntries };
  catalogEntries.set(
    'Names',
    options.indirectNames === true ? await editor.allocate(namesValue) : namesValue,
  );
  editor.set(
    rootRaw.objectNumber,
    { kind: 'dict', entries: catalogEntries },
    rootRaw.generationNumber,
  );
  return editor.save();
}

export interface ReadNode {
  /** この節の辞書が持つ鍵（`Kids`・`Names`・`Limits`） */
  readonly has: string[];
  /** `/Names` の鍵を、解いた文字列で */
  readonly names: string[];
  /** `/Limits` を、解いた文字列で */
  readonly limits?: string[];
  readonly kids: ReadNode[];
}

const textOf = (value: unknown): string => {
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  throw new Error(`not a string: ${String(value)}`);
};

function readNode(node: PDFDict): ReadNode {
  const names = node.lookup(PDFName.of('Names'));
  const limits = node.lookup(PDFName.of('Limits'));
  const kids = node.lookup(PDFName.of('Kids'));
  const keys: string[] = [];
  if (names instanceof PDFArray) {
    for (let i = 0; i + 1 < names.size(); i += 2) keys.push(textOf(names.lookup(i)));
  }
  const children: ReadNode[] = [];
  if (kids instanceof PDFArray) {
    for (let i = 0; i < kids.size(); i += 1) {
      const kid = kids.lookup(i);
      if (kid instanceof PDFDict) children.push(readNode(kid));
    }
  }
  return {
    has: ['Kids', 'Names', 'Limits'].filter((key) => node.has(PDFName.of(key))),
    names: keys,
    ...(limits instanceof PDFArray
      ? { limits: [textOf(limits.lookup(0)), textOf(limits.lookup(1))] }
      : {}),
    kids: children,
  };
}

/** 添付の名前の木を、pdf-lib で根から読む。 */
export function readEmbeddedFilesWithPdfLib(doc: PDFDocument): ReadNode {
  const names = doc.catalog.lookup(PDFName.of('Names'));
  if (!(names instanceof PDFDict)) throw new Error('no /Names');
  const ef = names.lookup(PDFName.of('EmbeddedFiles'));
  if (!(ef instanceof PDFDict)) throw new Error('no /EmbeddedFiles');
  return readNode(ef);
}

/** catalog の `/Names` が、参照で書かれているか（pdf-lib で見る）。 */
export function namesIsIndirect(doc: PDFDocument): boolean {
  return doc.catalog.get(PDFName.of('Names')) instanceof PDFRef;
}
