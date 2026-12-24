/**
 * 署名フィールドを持つ検体を作る（SPEC-WRITER-COMMON-ERRORS-018。変更 range-read-incremental）。
 *
 * 0.38.0 までのテストは、`%%EOF` の後ろに `% /ByteRange [0 0 0 0]` というコメントの行を足して
 * 「署名ありに見える」文書を作っていた。0.39.0 から署名辞書は署名フィールドの `V` から辿って
 * 数える（ISO 32000-2 §12.7.5.5）ので、コメントは数えない。ここでは、増分更新で
 * 署名フィールド（ウィジェット）と署名辞書を足し、`/AcroForm` の `/Fields` に載せる。
 *
 * `/ByteRange` は、足した後のファイルの上で `/Contents` の `<` と `>` の前後を指す
 * （配置は `fits`）。署名の値（`/Contents`）は 0 で埋める。writer はダイジェストを計算しない
 * （SPEC-WRITER-COMMON-ERRORS-012）ので、値は見ない。
 */

import { type CosObject, type CosRef, dictGet, PdfDocumentEditor } from 'normativepdf';

const PLACEHOLDER = 1_000_000_000; // 10 桁。後で同じ桁数の値に置き換える

const name = (value: string): CosObject => ({ kind: 'name', value });
const int = (value: number): CosObject => ({ kind: 'integer', value });
const dict = (entries: Record<string, CosObject>): CosObject => ({
  kind: 'dict',
  entries: new Map(Object.entries(entries)),
});

export interface SignatureFieldOptions {
  /** 署名辞書の `/SubFilter`。既定は `ETSI.CAdES.detached`（配置を判定する対象） */
  readonly subFilter?: string;
  /** フィールドの名前（`/T`）。既定は `Signature1` */
  readonly fieldName?: string;
}

/** `bytes` に増分更新で署名フィールドを 1 つ足したバイト列を返す */
export async function withSignatureField(
  bytes: Uint8Array,
  options: SignatureFieldOptions = {},
): Promise<Uint8Array> {
  const editor = await PdfDocumentEditor.open(bytes);
  const [page] = await editor.pages();
  if (!page?.ref) throw new Error('withSignatureField: the first page has no reference');

  const sig = await editor.allocate(
    dict({
      Type: name('Sig'),
      Filter: name('Adobe.PPKLite'),
      SubFilter: name(options.subFilter ?? 'ETSI.CAdES.detached'),
      ByteRange: {
        kind: 'array',
        items: [int(0), int(PLACEHOLDER), int(PLACEHOLDER), int(PLACEHOLDER)],
      },
      Contents: { kind: 'string', bytes: new Uint8Array(32), form: 'hex' },
    }),
  );
  const widget = await editor.allocate(
    dict({
      Type: name('Annot'),
      Subtype: name('Widget'),
      FT: name('Sig'),
      T: {
        kind: 'string',
        bytes: new TextEncoder().encode(options.fieldName ?? 'Signature1'),
        form: 'literal',
      },
      Rect: { kind: 'array', items: [int(0), int(0), int(0), int(0)] },
      F: int(132),
      P: page.ref,
      V: sig,
    }),
  );

  // ページの /Annots に足す。/Annots が間接参照の配列なら、その配列のほうを書き換える
  const pageDict = page.dict;
  const rawAnnots = dictGet(pageDict, 'Annots');
  const annots = await editor.resolve(rawAnnots ?? { kind: 'null' });
  const items = annots.kind === 'array' ? [...annots.items, widget] : [widget];
  if (rawAnnots?.kind === 'ref') {
    editor.set(rawAnnots.objectNumber, { kind: 'array', items }, rawAnnots.generationNumber);
  } else {
    const newPage = new Map(pageDict.entries);
    newPage.set('Annots', { kind: 'array', items });
    editor.set(
      page.ref.objectNumber,
      { kind: 'dict', entries: newPage },
      page.ref.generationNumber,
    );
  }

  // catalog の /AcroForm /Fields に足す
  const rootRef = dictGet(editor.trailer(), 'Root') as CosRef;
  const catalog = await editor.getCatalog();
  if (catalog.kind !== 'dict') throw new Error('withSignatureField: no catalog');
  const acro = await editor.resolve(dictGet(catalog, 'AcroForm') ?? { kind: 'null' });
  const acroEntries = acro.kind === 'dict' ? new Map(acro.entries) : new Map<string, CosObject>();
  const fields = await editor.resolve(acroEntries.get('Fields') ?? { kind: 'null' });
  acroEntries.set('Fields', {
    kind: 'array',
    items: fields.kind === 'array' ? [...fields.items, widget] : [widget],
  });
  acroEntries.set('SigFlags', int(3));
  const newCatalog = new Map(catalog.entries);
  newCatalog.set('AcroForm', { kind: 'dict', entries: acroEntries });
  editor.set(rootRef.objectNumber, { kind: 'dict', entries: newCatalog }, rootRef.generationNumber);

  // 追記する節の形は、直前の節に合わせる（相互参照ストリームの文書には相互参照ストリーム）
  const type = dictGet(editor.base.trailer, 'Type');
  const xref = type?.kind === 'name' && type.value === 'XRef' ? 'stream' : 'table';
  // 暗号化された文書には、足すオブジェクトを文書の鍵で暗号化して書く（乱数は固定の列でよい）
  let seed = 3;
  const random = (length: number) =>
    Uint8Array.from({ length }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed & 0xff;
    });
  const encrypted = dictGet(editor.base.trailer, 'Encrypt') !== undefined;
  const { bytes: draft } = await editor.appendUpdate(encrypted ? { xref, random } : { xref });

  // /ByteRange を、足した後のファイルの上で /Contents の < と > の前後を指す値に置き換える
  const out = Buffer.from(draft);
  const placeholder = `[0 ${PLACEHOLDER} ${PLACEHOLDER} ${PLACEHOLDER}]`;
  const at = out.lastIndexOf(placeholder, undefined, 'latin1');
  if (at < bytes.length) throw new Error('withSignatureField: /ByteRange placeholder not found');
  const contentsLt = out.indexOf('/Contents <', at, 'latin1') + '/Contents '.length;
  const gt = out.indexOf('>', contentsLt, 'latin1') + 1;
  const pad = (v: number) => String(v).padStart(10, '0');
  const ranges = `[0 ${pad(contentsLt)} ${pad(gt)} ${pad(out.length - gt)}]`;
  if (ranges.length !== placeholder.length) throw new Error('withSignatureField: width mismatch');
  out.write(ranges, at, 'latin1');
  return new Uint8Array(out);
}
