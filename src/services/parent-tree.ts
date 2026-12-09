/**
 * 構造の親ツリー（ISO 32000-2 §14.7.5.4）に項目を足す・外す —— normativepdf の `src/struct/` を使う。
 *
 * 0.31.1 までは、数の木（§7.9.7）の読み方がこのリポジトリに 3 通りあった。`struct-annot.ts` と
 * `struct-detach.ts` は根の `/Nums` しか読まず、`struct-dest.ts` は `/Kids` を辿っていた。
 * 根の `/Nums` しか読まない側は、`/Kids` の形の親ツリーを「項目が無い」と読み、足した項目 1 つ
 * だけの木で `/ParentTree` を置き換えていた（#41。S1000D Issue 4.2 で 12,895 項目 → 1 項目）。
 * 読み方を 1 つにするために、木の読み書きは normativepdf に置き、ここはそれを呼ぶだけにする
 * （normativepdf ADR-0011）。
 *
 * | 要件 | 何を言っているか |
 * |---|---|
 * | R-14.7.5.4-3 | 親ツリーは、内容項目であるオブジェクトごとに項目を持つ |
 * | R-14.7.5.4-9〜-11 | 足す項目の鍵は `/ParentTreeNextKey`。足したら増やす。どの鍵よりも大きい |
 * | §14.7.2 Table 354 | `/ParentTreeNextKey` は Optional（無い文書では、最大の鍵 + 1 を使う） |
 * | §6.3.2.1 | 書き足した部分は、既存の部分と整合していなければならない |
 *
 * 🔴 **条文に合わない親ツリーには書かない**（SPEC-WRITER-STRUCT-PARENT-TREE-003）。鍵が昇順でない木や
 * `/Limits` の合わない木では、足した項目を条文どおりの引き方で引けるとは限らない。項目を並べ替えたり
 * `/Limits` を直したりして書き進めると、呼び出し側は、直した覚えのない木を受け取ることになる。
 */

import {
  addToParentTree,
  type CosObject,
  type CosRef,
  dictGetRaw,
  lookupNumberTree,
  ParentTreeError,
  type PdfDocumentEditor,
  readParentTree,
  removeFromParentTree,
} from 'normativepdf';
import { PdfWriterError } from '../errors.js';

/** 親ツリーが条文に合わないことを、family のエラーの形にする。 */
function refusal(kinds: readonly string[], cause: string): PdfWriterError {
  const anomalies = [...new Set(kinds)];
  return new PdfWriterError(
    'The structure parent tree of this PDF (/StructTreeRoot /ParentTree, ISO 32000-2 §14.7.5.4) does not ' +
      `follow §7.9.7 / §14.7.5.4 (${anomalies.join(', ')}), so the structure tree was not written to. ` +
      'Adding or removing an entry would leave a tree in which entries cannot be found the way the standard ' +
      'describes.',
    'INVALID_PDF',
    {
      hint:
        'The input file has to be repaired by the tool that produced it. This server does not reorder or ' +
        'rebuild an existing parent tree.',
      detail: { reason: 'PARENT_TREE', anomalies, cause },
    },
  );
}

const apply = (
  editor: PdfDocumentEditor,
  objects: readonly { readonly ref: CosRef; readonly object: CosObject }[],
): void => {
  for (const { ref, object } of objects) {
    editor.set(ref.objectNumber, object, ref.generationNumber);
  }
};

/**
 * 親ツリーに項目を 1 つ足し、使った鍵を返す。`/ParentTreeNextKey` も進める。
 * 木の形（根が `/Nums` か `/Kids` か）は変えない。
 *
 * @throws PdfWriterError（`INVALID_PDF`）親ツリーか `/ParentTreeNextKey` が条文に合わないとき
 */
export async function addParentTreeEntry(
  editor: PdfDocumentEditor,
  structTreeRoot: CosRef,
  value: CosRef,
): Promise<number> {
  try {
    const added = await addToParentTree(editor, structTreeRoot, value);
    apply(editor, added.objects);
    return added.key;
  } catch (error) {
    if (error instanceof ParentTreeError) {
      throw refusal(
        error.anomalies.map((a) => a.kind),
        error.message,
      );
    }
    throw error;
  }
}

/**
 * 鍵の項目を親ツリーから外す。外した項目の値（構造要素への参照）と、どこからも参照されなく
 * なった節を返す。親ツリーに無い鍵は飛ばす。`/ParentTreeNextKey` は変えない（R-14.7.5.4-9）。
 *
 * @throws PdfWriterError（`INVALID_PDF`）親ツリーか `/ParentTreeNextKey` が条文に合わないとき
 */
export async function removeParentTreeEntries(
  editor: PdfDocumentEditor,
  structTreeRoot: CosRef,
  keys: readonly number[],
): Promise<{ elements: CosRef[]; orphaned: CosRef[] }> {
  const elements: CosRef[] = [];
  const orphaned: CosRef[] = [];
  const wanted = [...new Set(keys)];
  if (wanted.length === 0) return { elements, orphaned };

  // 外す前に木の全体を読む。項目が引けなかっただけなのか、木が読めないのかを分けるため
  const read = await readParentTree(editor, structTreeRoot);
  if (!read.reached) return { elements, orphaned };
  if (read.anomalies.length > 0) {
    throw refusal(
      read.anomalies.map((a) => a.kind),
      read.anomalies.map((a) => a.message).join('; '),
    );
  }

  for (const key of wanted) {
    const root = await editor.resolve(structTreeRoot);
    const tree = root.kind === 'dict' ? dictGetRaw(root, 'ParentTree') : undefined;
    if (tree === undefined) break;
    const found = await lookupNumberTree(editor, tree, key);
    // R-14.7.5.4-6: オブジェクトの項目の値は、親の要素への間接参照
    if (!found.found || found.value.kind !== 'ref') continue;
    try {
      const edit = await removeFromParentTree(editor, structTreeRoot, key);
      apply(editor, edit.objects);
      orphaned.push(...edit.orphaned);
    } catch (error) {
      if (error instanceof ParentTreeError) {
        throw refusal(
          error.anomalies.map((a) => a.kind),
          error.message,
        );
      }
      throw error;
    }
    elements.push(found.value);
  }
  return { elements, orphaned };
}
