/**
 * 名前で書いたリンクの行き先を、出力で引けるかで確かめる（#38・SPEC-WRITER-PAGE-COPY-003）。
 *
 * ページを写すツールは、`/Names /Dests` を出力にあるページを指す項目だけにする（#34）。
 * リンク注釈が行き先を名前で書いていると（§12.3.2.4）、その名前を外した後もリンクが残り、
 * 押しても飛ばない。明示的な行き先（配列）は `copyValue` が運ばないページを `null` にするが、
 * 名前はページへの参照ではないので、そこには当たらない。
 *
 * 名前の引き方は §12.3.2.4 のとおり 2 つある:
 *   - 名前オブジェクト（PDF 1.1）: 目録の `/Dests` 辞書
 *   - バイト列（PDF 1.2）: 名前辞書の `/Dests` の名前木（§7.9.6）
 * 比べ方は Annex J.3.3（文字列）・J.3.4（名前）で、どちらもバイトで比べる。
 *
 * 引けない名前のリンクは、行き先だけを外し、注釈は残す（2026-12-06 の判断）:
 *   - 注釈の `/Dest` が名前 → `/Dest` を外す（Table 176: Optional）
 *   - 注釈の `/A` が GoTo（§12.6.4.2）で `/D` が名前 → `/A` を外す。GoTo の `/D` は Required
 *     なので、`/D` だけを外すことも `null` にすることもできない
 * GoToR などほかのアクションの名前は、別のファイルの行き先（§12.3.2.4 NOTE 1）なので触らない。
 */

import { type CosDict, type CosObject, dictGet, type PdfDocumentEditor } from 'normativepdf';
import { nameTreeLeaves } from './doc-level.js';

const COS_NULL: CosObject = { kind: 'null' };

/** 名前（名前オブジェクトかバイト列）を、比べるための鍵にする。種類が違えば別の鍵 */
function nameKey(value: CosObject): string | undefined {
  if (value.kind === 'name') return `n:${value.value}`;
  if (value.kind === 'string') return `s:${Buffer.from(value.bytes).toString('hex')}`;
  return undefined;
}

/** 出力で引ける名前の集合（目録の `/Dests` 辞書の鍵と、名前木の鍵） */
async function resolvableNames(editor: PdfDocumentEditor): Promise<Set<string>> {
  const out = new Set<string>();
  const catalog = await editor.resolve(dictGet(editor.trailer(), 'Root') ?? COS_NULL);
  if (catalog.kind !== 'dict') return out;
  const dests = await editor.resolve(dictGet(catalog, 'Dests') ?? COS_NULL);
  if (dests.kind === 'dict') for (const key of dests.entries.keys()) out.add(`n:${key}`);
  const names = await editor.resolve(dictGet(catalog, 'Names') ?? COS_NULL);
  if (names.kind === 'dict') {
    const tree = dictGet(names, 'Dests');
    if (tree !== undefined) {
      for (const [key] of await nameTreeLeaves(editor, tree)) {
        const k = nameKey(key);
        if (k !== undefined && key.kind === 'string') out.add(k);
      }
    }
  }
  return out;
}

/** 引けない名前を行き先に持つリンクなら、外す項目の名前（`Dest` か `A`）。そうでなければ undefined */
async function unresolvedKey(
  editor: PdfDocumentEditor,
  annot: CosDict,
  known: Set<string>,
): Promise<'Dest' | 'A' | undefined> {
  const subtype = await editor.resolve(dictGet(annot, 'Subtype') ?? COS_NULL);
  if (subtype.kind !== 'name' || subtype.value !== 'Link') return undefined;

  const dest = await editor.resolve(dictGet(annot, 'Dest') ?? COS_NULL);
  const destKey = nameKey(dest);
  if (destKey !== undefined) return known.has(destKey) ? undefined : 'Dest';

  const action = await editor.resolve(dictGet(annot, 'A') ?? COS_NULL);
  if (action.kind !== 'dict') return undefined;
  const s = await editor.resolve(dictGet(action, 'S') ?? COS_NULL);
  if (s.kind !== 'name' || s.value !== 'GoTo') return undefined;
  const target = nameKey(await editor.resolve(dictGet(action, 'D') ?? COS_NULL));
  if (target === undefined) return undefined;
  return known.has(target) ? undefined : 'A';
}

function without(dict: CosDict, key: string): CosDict {
  const entries = new Map(dict.entries);
  entries.delete(key);
  return { kind: 'dict', entries };
}

/**
 * 出力のリンク注釈のうち、名前が出力で引けないものの行き先を外す。外した注釈の数を返す。
 * 保存の前に、名前木を組み終えた出力に対して呼ぶ。
 */
export async function dropUnresolvedNamedLinks(editor: PdfDocumentEditor): Promise<number> {
  const known = await resolvableNames(editor);
  let dropped = 0;
  for (const page of await editor.pages()) {
    const annotsRaw = dictGet(page.dict, 'Annots');
    if (annotsRaw === undefined) continue;
    const annots = await editor.resolve(annotsRaw);
    if (annots.kind !== 'array') continue;

    let rebuilt: CosObject[] | undefined; // 直接オブジェクトの注釈を書き換えたときだけ作る
    for (const [i, item] of annots.items.entries()) {
      const annot = await editor.resolve(item);
      if (annot.kind !== 'dict') continue;
      const key = await unresolvedKey(editor, annot, known);
      if (key === undefined) continue;
      dropped += 1;
      if (item.kind === 'ref') {
        editor.set(item.objectNumber, without(annot, key), item.generationNumber);
      } else {
        rebuilt ??= [...annots.items];
        rebuilt[i] = without(annot, key);
      }
    }
    if (rebuilt === undefined) continue;
    const array: CosObject = { kind: 'array', items: rebuilt };
    if (annotsRaw.kind === 'ref') {
      editor.set(annotsRaw.objectNumber, array, annotsRaw.generationNumber);
    } else if (page.ref !== null) {
      const entries = new Map(page.dict.entries);
      entries.set('Annots', array);
      editor.set(page.ref.objectNumber, { kind: 'dict', entries }, page.ref.generationNumber);
    }
  }
  return dropped;
}

/** 外した数の警告文。0 なら undefined */
export function droppedLinksWarning(count: number): string | undefined {
  if (count === 0) return undefined;
  return (
    `Removed the destination of ${count} link annotation(s) whose named destination ` +
    '(ISO 32000-2 §12.3.2.4) is not in the output: the annotations are kept, but they no ' +
    'longer point anywhere.'
  );
}
