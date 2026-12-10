/**
 * 埋め込みファイル（§7.11.4 / §14.13）を COS の上で書く —— Phase 3 の L4′.2。
 *
 * 旧実装は `attachment.ts` の `attachFile`（pdf-lib の `doc.attach` に委ねていた）。
 * **器だけを変えた**もので、書く辞書の形は同じである。
 *
 * | 要件 | 何を言っているか |
 * |---|---|
 * | Table 43（§7.11.3） | ファイル指定辞書は `/Type /Filespec`、`/F`（ファイル指定文字列）、`/UF`（テキスト文字列） |
 * | Table 44 | `/EF` の `/F` が埋め込みファイルストリーム |
 * | Table 45（§7.11.4.2） | 埋め込みファイルストリームは `/Type /EmbeddedFile`、`/Subtype` は MIME 型の名前、`/Params` に `/Size` と日時 |
 * | §7.9.6 | 名前の木は normativepdf の `readNameTree`・`insertIntoNameTree` で読み書きする。鍵の順は、解いた文字列の符号位置の順 |
 * | §14.13 | `/AF`（associated files）で文書に結び付ける |
 *
 * ⚠️ **添付の中身は非圧縮で書く。** 旧実装（pdf-lib）は FlateDecode を掛けていたが、
 * normativepdf は書き側 Flate を拒む（ADR-0003 §4）。`/Filter` は任意（§7.3.8.2）で、
 * 埋め込みファイルの圧縮を求める条文は無い。
 */

import { readFile, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
  COS_NULL,
  type CosDict,
  type CosObject,
  compareNameTreeKeysAsText,
  decodeTextString,
  dictGet,
  dictGetRaw,
  insertIntoNameTree,
  type NameTree,
  NameTreeError,
  type PdfDocumentEditor,
  readNameTree,
} from 'normativepdf';
import { ENV_KEYS, outputDate } from '../config.js';
import { LIMITS } from '../constants.js';
import { PdfWriterError } from '../errors.js';
import type { AttachmentRelationship } from '../types/index.js';
import { arr, dict, int, name, stream, textString } from './cos.js';
import { textOf } from './cos-read.js';
import { guessMimeType } from './mime.js';
import { pdfDate } from './pdf-date.js';

export interface EmbeddedFileInfo {
  name: string;
  description?: string;
  relationship?: string;
  mimeType?: string;
}

export interface AttachFileOptions {
  filePath: string;
  name?: string;
  description?: string;
  mimeType?: string;
  relationship?: AttachmentRelationship;
}

export interface AttachedFile {
  name: string;
  bytes: number;
  mimeType: string;
  relationship: AttachmentRelationship;
}

const RELATIONSHIPS: Record<AttachmentRelationship, string> = {
  Source: 'Source',
  Data: 'Data',
  Alternative: 'Alternative',
  Supplement: 'Supplement',
  Unspecified: 'Unspecified',
};

async function readCatalog(editor: PdfDocumentEditor): Promise<CosDict> {
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  const catalog = rootRaw === undefined ? COS_NULL : await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict') {
    throw new PdfWriterError('/Root does not resolve to the catalog dictionary', 'INVALID_PDF');
  }
  return catalog;
}

async function updateCatalog(
  editor: PdfDocumentEditor,
  mutate: (entries: Map<string, CosObject>) => void,
): Promise<void> {
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw === undefined) {
    throw new PdfWriterError('the trailer has no /Root (§7.5.5 Table 15)', 'INVALID_PDF');
  }
  const catalog = await readCatalog(editor);
  const entries = new Map<string, CosObject>(catalog.entries);
  mutate(entries);
  if (rootRaw.kind === 'ref') {
    editor.set(rootRaw.objectNumber, { kind: 'dict', entries }, rootRaw.generationNumber);
  } else {
    editor.setTrailerEntry('Root', { kind: 'dict', entries });
  }
}

/**
 * 鍵の順の比べ方。名前をテキスト文字列（§7.9.2.2.1）として解いた、Unicode の符号位置の順。
 *
 * §7.9.6 は「lexical order」を定義していない。qpdf と PDFium は鍵を解いてから比べるので、
 * バイト列の順で並べると、符号化の混ざった木（ASCII の名前と UTF-16BE の名前）で、
 * 添付が名前から引けなくなる（normativepdf ADR-0011、SPEC-WRITER-ATTACH-FILE-002）。
 */
const TEXT_ORDER = { compareKeys: compareNameTreeKeysAsText } as const;

/** `/Names` の `/EmbeddedFiles` の名前の木（§7.9.6）がどこにあるか。 */
interface EmbeddedFilesPlace {
  readonly catalog: CosDict;
  /** catalog の `/Names` の値（参照か、直接の辞書か、無いか） */
  readonly namesRaw: CosObject | undefined;
  readonly namesDict: CosDict | undefined;
  /** `/EmbeddedFiles` の値（参照か、直接の辞書か、無いか） */
  readonly rootRaw: CosObject | undefined;
  /** 名前の木の根が辞書として読めたか */
  readonly hasRoot: boolean;
}

async function locateEmbeddedFiles(editor: PdfDocumentEditor): Promise<EmbeddedFilesPlace> {
  const catalog = await readCatalog(editor);
  const namesRaw = dictGetRaw(catalog, 'Names');
  const names = namesRaw === undefined ? COS_NULL : await editor.resolve(namesRaw);
  const namesDict = names.kind === 'dict' ? names : undefined;
  const rootRaw = namesDict === undefined ? undefined : dictGetRaw(namesDict, 'EmbeddedFiles');
  const root = rootRaw === undefined ? COS_NULL : await editor.resolve(rootRaw);
  return { catalog, namesRaw, namesDict, rootRaw, hasRoot: root.kind === 'dict' };
}

/**
 * 名前の木を、根から葉まで読む（根が `/Names` の形でも `/Kids` の形でも）。木が無ければ `null`。
 *
 * 0.32.0 までは根の `/Names` しか読まなかった。根が `/Kids` の形の文書では項目が 0 件に見え、
 * 根に `/Names` を足していた（R-7.9.6-6 に合わない木になる。SPEC-WRITER-ATTACH-FILE-001）。
 */
async function readEmbeddedFilesTree(
  editor: PdfDocumentEditor,
  place: EmbeddedFilesPlace,
): Promise<NameTree | null> {
  if (!place.hasRoot || place.rootRaw === undefined) return null;
  return readNameTree(editor, place.rootRaw, TEXT_ORDER);
}

/** 名前の木が条文に合わないことを、family のエラーの形にする。 */
function nameTreeRefusal(kinds: readonly string[], cause: string): PdfWriterError {
  const anomalies = [...new Set(kinds)];
  return new PdfWriterError(
    'The name tree of embedded files in this PDF (/Names /EmbeddedFiles) does not follow ISO 32000-2 ' +
      `§7.9.6 (${anomalies.join(', ')}), so no attachment was added. Adding an entry would leave a tree ` +
      'in which attachments cannot be found by name the way the standard describes.',
    'INVALID_PDF',
    {
      hint:
        'The input file has to be repaired by the tool that produced it; this server does not reorder or ' +
        'rebuild an existing name tree. If the file came from attach_file of pdf-writer-mcp 0.32.0 or ' +
        'earlier applied to a document whose /EmbeddedFiles root had /Kids, attach the files again ' +
        'starting from the original document.',
      detail: { reason: 'NAME_TREE', anomalies, cause },
    },
  );
}

/**
 * 読んだ木に、書く前に断る記録があるか。根が空の辞書であること（`no-kids-no-entries` だけの
 * 1 節の木）は数えない —— normativepdf の `insertIntoNameTree` も、その形には足す。
 */
function refusedKinds(tree: NameTree): string[] {
  const kinds = tree.anomalies.map((anomaly) => anomaly.kind);
  const emptyRootOnly =
    tree.nodeCount === 1 && kinds.every((kind) => kind === 'no-kids-no-entries');
  return emptyRootOnly ? [] : kinds;
}

/** 埋め込まれているファイルを、木の順に列挙する（名前・説明・関係・MIME 型）。 */
export async function listEmbeddedFiles(editor: PdfDocumentEditor): Promise<EmbeddedFileInfo[]> {
  const tree = await readEmbeddedFilesTree(editor, await locateEmbeddedFiles(editor));
  const out: EmbeddedFileInfo[] = [];

  for (const entry of tree?.entries ?? []) {
    const key = decodeTextString(entry.key);
    const info: EmbeddedFileInfo = { name: key };

    const spec = await editor.resolve(entry.value);
    if (spec.kind === 'dict') {
      const desc = textOf(await editor.resolve(dictGet(spec, 'Desc') ?? COS_NULL));
      if (desc !== undefined && desc !== '') info.description = desc;
      const rel = dictGet(spec, 'AFRelationship');
      if (rel?.kind === 'name') info.relationship = rel.value;
      const ef = await editor.resolve(dictGet(spec, 'EF') ?? COS_NULL);
      if (ef.kind === 'dict') {
        const file = await editor.resolve(dictGet(ef, 'F') ?? COS_NULL);
        if (file.kind === 'stream') {
          const subtype = dictGet(file.dict, 'Subtype');
          if (subtype?.kind === 'name') info.mimeType = subtype.value;
        }
      }
    }
    out.push(info);
  }
  return out;
}

/**
 * `/Params` の日時（Table 45）。
 *
 * **埋め込むファイル自身**の日時を書く。PDF を作った時刻を書くのは
 * 「この CSV は PDF を作った瞬間に作られた」という嘘であり、電帳法・PDF/A-3 の
 * 文脈では添付データの日時そのものが証跡になる。
 * `SOURCE_DATE_EPOCH`（E-6）が設定されているときだけ、再現性を優先して固定値で上書きする。
 */
async function attachmentDates(absPath: string): Promise<{ creation: Date; modification: Date }> {
  if (process.env[ENV_KEYS.SOURCE_DATE_EPOCH]) {
    const fixed = outputDate();
    return { creation: fixed, modification: fixed };
  }
  const stats = await stat(absPath);
  // birthtime はファイルシステムによっては 0 や mtime を返す。信用できないときは mtime で代用
  const birth = stats.birthtime;
  const usableBirth = birth instanceof Date && birth.getTime() > 0 ? birth : stats.mtime;
  return { creation: usableBirth, modification: stats.mtime };
}

/**
 * ファイルを PDF に埋め込む。同名の添付が既にあれば断る（名前の木の鍵は一意）。
 * 名前の木が §7.9.6 に合わないときも断る。
 */
export async function attachFile(
  editor: PdfDocumentEditor,
  options: AttachFileOptions,
): Promise<AttachedFile> {
  const abs = resolve(options.filePath);
  let bytes: Uint8Array;
  try {
    bytes = await readFile(abs);
  } catch {
    throw new PdfWriterError(`Cannot read the file to attach: ${abs}`, 'INVALID_ARGUMENT');
  }
  if (bytes.length > LIMITS.ATTACHMENT_MAX_BYTES) {
    throw new PdfWriterError(
      `Attachment is too large (${bytes.length} bytes, max ${LIMITS.ATTACHMENT_MAX_BYTES})`,
      'INVALID_ARGUMENT',
    );
  }

  const fileName = options.name ?? basename(abs);
  if (fileName.trim() === '') {
    throw new PdfWriterError('name must not be empty', 'INVALID_ARGUMENT');
  }
  // 書く前に木を読む。条文に合わない木には足さない（SPEC-WRITER-ATTACH-FILE-004）
  const place = await locateEmbeddedFiles(editor);
  const tree = await readEmbeddedFilesTree(editor, place);
  if (tree !== null) {
    const kinds = refusedKinds(tree);
    if (kinds.length > 0) {
      throw nameTreeRefusal(kinds, tree.anomalies.map((anomaly) => anomaly.message).join('; '));
    }
  }
  // 同じ名前かどうかは、解いた文字列で比べる。バイト列で比べると `(A)` と `<FEFF0041>` が別の鍵に
  // なるが、qpdf と PDFium はこの 2 つを区別しない（SPEC-WRITER-ATTACH-FILE-003）
  if ((tree?.entries ?? []).some((entry) => decodeTextString(entry.key) === fileName)) {
    throw new PdfWriterError(
      `An attachment named "${fileName}" already exists in this PDF. Pass a different "name".`,
      'INVALID_ARGUMENT',
    );
  }

  const mimeType = options.mimeType ?? guessMimeType(fileName);
  const relationship = options.relationship ?? 'Unspecified';
  const dates = await attachmentDates(abs);

  // Table 45: 埋め込みファイルストリーム。`/Subtype` は MIME 型を名前にしたもの
  const fileStream = await editor.allocate(
    stream(
      [
        ['Type', name('EmbeddedFile')],
        ['Subtype', name(mimeType)],
        [
          'Params',
          dict([
            ['Size', int(bytes.length)],
            ['CreationDate', textString(pdfDate(dates.creation))],
            ['ModDate', textString(pdfDate(dates.modification))],
          ]),
        ],
      ],
      bytes,
    ),
  );

  // Table 43 / Table 44: ファイル指定辞書
  const spec = await editor.allocate(
    dict([
      ['Type', name('Filespec')],
      ['F', textString(fileName)],
      ['UF', textString(fileName)],
      ['EF', dict([['F', fileStream]])],
      ...(options.description !== undefined && options.description !== ''
        ? ([['Desc', textString(options.description)]] as const)
        : []),
      ['AFRelationship', name(RELATIONSHIPS[relationship])],
    ]),
  );

  // 名前の木へ 1 項目足す。すでにある項目と節の形は変えない（SPEC-WRITER-ATTACH-FILE-001）
  const key = textString(fileName);
  if (key.kind !== 'string') throw new PdfWriterError('name is not a string', 'INTERNAL_ERROR');
  let edit: Awaited<ReturnType<typeof insertIntoNameTree>>;
  try {
    edit = await insertIntoNameTree(
      editor,
      place.hasRoot && place.rootRaw !== undefined ? place.rootRaw : COS_NULL,
      key.bytes,
      spec,
      TEXT_ORDER,
    );
  } catch (error) {
    if (!(error instanceof NameTreeError)) throw error;
    throw nameTreeRefusal(
      error.anomalies.map((anomaly) => anomaly.kind),
      error.message,
    );
  }
  for (const { ref, object } of edit.objects) {
    editor.set(ref.objectNumber, object, ref.generationNumber);
  }
  // 根が参照でないとき（木が無い・根が `/Names` 辞書の中に直接ある）は、根そのものが返る。
  // 根が参照のときは `edit.objects` に入っているので、ここには来ない
  if (edit.root !== undefined) {
    const { namesRaw, namesDict } = place;
    const entries = new Map<string, CosObject>(namesDict?.entries ?? []);
    entries.set('EmbeddedFiles', edit.root);
    if (namesRaw !== undefined && namesRaw.kind === 'ref' && namesDict !== undefined) {
      editor.set(namesRaw.objectNumber, { kind: 'dict', entries }, namesRaw.generationNumber);
    } else {
      await updateCatalog(editor, (catalogEntries) => {
        catalogEntries.set('Names', { kind: 'dict', entries });
      });
    }
  }

  const catalog = await readCatalog(editor);
  // §14.13: `/AF` で文書に結び付ける
  const afRaw = dictGetRaw(catalog, 'AF');
  const af = afRaw === undefined ? COS_NULL : await editor.resolve(afRaw);
  const afItems = af.kind === 'array' ? [...af.items, spec] : [spec];
  if (afRaw !== undefined && afRaw.kind === 'ref' && af.kind === 'array') {
    editor.set(afRaw.objectNumber, arr(afItems), afRaw.generationNumber);
  } else {
    await updateCatalog(editor, (entries) => {
      entries.set('AF', arr(afItems));
    });
  }

  return { name: fileName, bytes: bytes.length, mimeType, relationship };
}
