/**
 * XMP（`/Metadata`）と Info の同期を COS の上に置いたもの —— Phase 3 の L4′.2。
 *
 * 旧実装は `xmp.ts` の `syncXmpWithInfo` / `infoCreationDateIso`（102 行）で、
 * pdf-lib の `PDFDocument` を取る。**パケットを組み立てる `buildXmpPacket`（105 行）は
 * pdf-lib に触らないので、そのまま呼ぶ。** 変えたのは器だけである。
 *
 * B-9（SPEC-AUDIT Phase 1）: §14.3.3 は Info を PDF 2.0 で非推奨とし、XMP を持つ文書では
 * 両者の食い違いが dc:title 等の不一致（読み上げ・保存検証の誤り）になる。
 * Info を更新した後に呼ぶと、Info の現在値で XMP を組み直す。
 *
 * 0.28.0（SPEC-WRITER-OUTPUT-VERSION-003）から、既存 XMP のプロパティは指示されたもの以外を
 * **書かれていたとおりに運ぶ**（`xmp-carry.ts`）。作り直すのは宣言（`pdfuaid` / `pdfaid` /
 * `tdm`）と日付（`xmp:CreateDate` / `ModifyDate` / `MetadataDate`）と、指示された値だけ。
 * 既存 XMP に無い値は Info から補う。`xmp:CreateDate` が既存 XMP に無ければ
 * Info の `/CreationDate` から補う（W-6）。
 *
 * 差し替えは**同一 ref への `set`** で行い、catalog には触れない（増分更新で dirty が 1 つで済む）。
 */

import {
  COS_NULL,
  type CosDict,
  type CosObject,
  type CosRef,
  type CosStream,
  decodeStream,
  dictGet,
  dictGetRaw,
  type PdfDocumentEditor,
} from 'normativepdf';
import { documentDate, PACKAGE_INFO } from '../config.js';
import { name, stream } from './cos.js';
import { pdfDateToIso, textOf } from './cos-read.js';
import { buildXmpPacket, escapeXml, type XmpOptions } from './xmp-build.js';
import { descriptionOf, readXmpProperties, replaceDefaultAltItem } from './xmp-carry.js';

/** `/Info` を辞書として読む（無ければ `undefined`）。 */
async function readInfo(editor: PdfDocumentEditor): Promise<CosDict | undefined> {
  const raw = dictGetRaw(editor.trailer(), 'Info');
  if (raw === undefined || raw.kind === 'null') return undefined;
  const resolved = await editor.resolve(raw);
  return resolved.kind === 'dict' ? resolved : undefined;
}

/** `/Info` の 1 項目をテキストとして読む。 */
async function infoText(editor: PdfDocumentEditor, key: string): Promise<string | undefined> {
  const info = await readInfo(editor);
  if (info === undefined) return undefined;
  const value = await editor.resolve(dictGet(info, key) ?? { kind: 'null' });
  return textOf(value);
}

/**
 * Info の `/CreationDate`（§7.9.4）を UTC の ISO 8601 で返す。
 *
 * ここを見ずに現在時刻へ落とすと、Info の作成日時と `xmp:CreateDate` が食い違う文書を
 * 自分で作ることになり、R-14.3.4-4「両者が fully equivalent である限り他方へ追記してよい」の
 * 条件に反する（発見経緯 = 制約テーブル PoC CT-META-4）。
 *
 * 読めない値・暦に無い日は `undefined`（壊れた値を XMP へ複製しない）。
 */
export async function infoCreationDateIso(editor: PdfDocumentEditor): Promise<string | undefined> {
  const raw = await infoText(editor, 'CreationDate');
  if (raw === undefined) return undefined;
  return pdfDateToIso(raw);
}

/**
 * XMP パケットを `/Metadata` に置く（§14.3.2）。
 *
 * **既存の `/Metadata` が間接参照なら同じ番号を差し替える。** 旧実装
 * （`xmp.ts` の `setXmpMetadata`）は毎回新しいオブジェクトを登録して catalog を
 * 書き換えていたので、呼ぶたびにオブジェクトが 1 つ増え、古い方はどこからも
 * 参照されないまま残っていた。同じ番号に書けば増分更新でも dirty が 1 つで済む。
 */
async function attachXmp(editor: PdfDocumentEditor, packet: string): Promise<AttachResult> {
  const replacement = stream(
    [
      ['Type', name('Metadata')],
      ['Subtype', name('XML')],
    ],
    new TextEncoder().encode(packet),
  );

  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw === undefined) return { catalogTouched: false };
  const catalog = await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict') return { catalogTouched: false };

  const raw = dictGetRaw(catalog, 'Metadata');
  if (raw !== undefined && raw.kind === 'ref') {
    editor.set(raw.objectNumber, replacement, raw.generationNumber);
    return { ref: raw, catalogTouched: false };
  }

  const ref = await editor.allocate(replacement);
  const entries = new Map<string, CosObject>(catalog.entries);
  entries.set('Metadata', ref);
  if (rootRaw.kind === 'ref') {
    editor.set(rootRaw.objectNumber, { kind: 'dict', entries }, rootRaw.generationNumber);
  } else {
    editor.setTrailerEntry('Root', { kind: 'dict', entries });
  }
  return { ref, catalogTouched: true };
}

interface AttachResult {
  ref?: CosRef;
  catalogTouched: boolean;
}

/**
 * XMP を**新しく書く**（`xmp.ts` の `setXmpMetadata` の COS 版）。
 *
 * 既存 XMP からの引き継ぎはしない —— 引き継ぐのは `syncXmpWithInfo` の役目である。
 * 呼び出し側が `createDate` を明示すること（W-6）: ここで補うと、生成経路が
 * `SOURCE_DATE_EPOCH`（E-6）の決定論を失う。
 */
export async function writeXmpMetadata(
  editor: PdfDocumentEditor,
  opts: XmpOptions,
): Promise<AttachResult> {
  return attachXmp(editor, buildXmpPacket({ now: documentDate(editor), ...opts }));
}

export interface XmpSyncResult {
  /** XMP を更新したか（`/Metadata` が無ければ false） */
  updated: boolean;
  /** 同一 ref に差し替えた場合の参照（増分更新の dirty 追跡用） */
  ref?: CosRef;
  /** catalog 自体を書き換えたか（`/Metadata` が直接オブジェクトだった場合） */
  catalogTouched: boolean;
  warnings: string[];
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&',
};

/**
 * XML の文字参照を戻す（1 回の走査で。順に置き換えると `&amp;lt;` が `<` になる）。
 * 定義済みの 5 つの実体参照（XML 1.0 §4.6）と、数値文字参照 `&#NNN;`・`&#xHHHH;`（§4.1）。
 * 他のツールが書いた XMP は、記号や絵文字を数値文字参照で書いていることがある。
 * 戻せない参照（範囲外の数値・未定義の名前）はそのまま残す。
 */
function xmlUnescape(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.replace(/&(#x[0-9A-Fa-f]+|#[0-9]+|[A-Za-z]+);/g, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_ENTITIES[body] ?? whole;
  });
}

/** XMP の `xmp:CreatorTool` の値（文字参照を戻す）。無ければ `undefined` */
export function xmpCreatorToolOf(xmp: string | null | undefined): string | undefined {
  if (xmp === null || xmp === undefined) return undefined;
  return xmlUnescape(/<xmp:CreatorTool>([^<]*)<\/xmp:CreatorTool>/.exec(xmp)?.[1]);
}

/**
 * XMP の `dc:title` の最初の項目（`rdf:Alt` の最初の `rdf:li`）を、文字参照を戻して返す。
 * 複数の言語の項目（ISO 32000-2 §14.3.3 の例は x-default・en・de の 3 つ）は最初の 1 つしか
 * 拾わない。書き戻す側（buildXmpPacket）が項目を 1 つしか書かないため（制限）。
 */
export function xmpTitleOf(xmp: string | null | undefined): string | undefined {
  if (xmp === null || xmp === undefined) return undefined;
  return xmlUnescape(/<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]*)<\/rdf:li>/.exec(xmp)?.[1]);
}

/**
 * 単純な値のプロパティを、要素の形（`<pdfaid:part>3</pdfaid:part>`）と属性の形
 * （`pdfaid:part="3"`）の両方から読む。XMP は同じ値をどちらの形でも書け（ISO 16684-1 §7.9.2.2）、
 * pyHanko のように、署名のときにパケットを属性の形へ書き直す処理系がある。
 */
function simpleValue(text: string, qname: string, value: string): string | undefined {
  return (new RegExp(`<${qname}>\\s*(${value})\\s*</${qname}>`).exec(text) ??
    new RegExp(`\\s${qname}\\s*=\\s*["'](${value})["']`).exec(text))?.[1];
}

/** 既存 XMP から引き継ぐ事実を取り出す。 */
const facts = (text: string) => ({
  pdfuaPart: simpleValue(text, 'pdfuaid:part', '\\d+'),
  // PDF/UA-2 の宣言は part と rev の対（ISO 14289-2 §5）。part だけ運ぶと rev が消える
  pdfuaRev: simpleValue(text, 'pdfuaid:rev', '\\d+'),
  // dc:title の最初の項目（xmp-build が書く rdf:Alt の rdf:li）。実体参照は戻して持つ
  title: xmpTitleOf(text),
  lang: /<dc:language>[\s\S]*?<rdf:li>([^<]*)<\/rdf:li>/.exec(text)?.[1],
  createDate: simpleValue(text, 'xmp:CreateDate', '[^<"\'\\s]+'),
  pdfaPart: simpleValue(text, 'pdfaid:part', '\\d+'),
  pdfaConformance: simpleValue(text, 'pdfaid:conformance', '[^<"\'\\s]+'),
  pdfaRev: simpleValue(text, 'pdfaid:rev', '\\d+'),
  // #4: TDMRep は既存 XMP から引き継ぐ。読む側は Report の 2 綴り（…tdmrep/ と …tdmrep#）の
  // どちらで宣言されていても `tdm:` 要素・属性を拾う（prefix は慣用の tdm に限る）
  tdmReservation: simpleValue(text, 'tdm:reservation', '[01]'),
  tdmPolicy: simpleValue(text, 'tdm:policy', '[^<"\'\\s]+'),
});

/** `set_metadata` が書き換えを指示した文書メタデータ（Info の鍵に対応する名前） */
export interface XmpInstructed {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  /**
   * `pdf:Producer`。`set_metadata` の引数には無く、Info を XMP に移す経路が writer の名前を
   * 渡す（SPEC-WRITER-OUTPUT-VERSION-008。Table 349 NOTE 6: PDF に変換した処理系）
   */
  producer?: string;
}

/** writer の名前（`pdf:Producer`・生成時の `xmp:CreatorTool` に書く値） */
export const WRITER_NAME = `${PACKAGE_INFO.name}/${PACKAGE_INFO.version}`;

/**
 * SPEC-WRITER-OUTPUT-VERSION-008（#49）: Info を XMP に移すときに渡す値。
 * `Creator`（元の文書を作った処理系。Table 349 NOTE 5）は値のまま `xmp:CreatorTool` に、
 * `pdf:Producer`（PDF に変換した処理系。NOTE 6）は writer の名前にする。
 * `inputProducer` は入力の Info の `Producer`（warnings に書くため）。
 */
export async function infoMoveValues(editor: PdfDocumentEditor): Promise<{
  instructed: XmpInstructed;
  inputProducer: string | undefined;
}> {
  const creator = await infoText(editor, 'Creator');
  return {
    instructed: { ...(creator !== undefined ? { creator } : {}), producer: WRITER_NAME },
    inputProducer: await infoText(editor, 'Producer'),
  };
}

/** 入力の `Producer` を writer の名前で置き換えたことを書く 1 文。置き換えていなければ `null` */
export function producerReplacedNote(inputProducer: string | undefined): string | null {
  if (inputProducer === undefined || inputProducer === WRITER_NAME) return null;
  return (
    `The Info entry Producer ("${inputProducer}") was replaced, not moved: pdf:Producer in XMP now ` +
    `names this server (${WRITER_NAME}), because Producer is the tool that wrote this PDF ` +
    '(ISO 32000-2 §14.3.3 Table 349).'
  );
}

/** 書き手が自分で組み立てるので、既存の値をそのまま運ばないプロパティ */
const REGENERATED: ReadonlyMap<string, ReadonlySet<string> | 'all'> = new Map<
  string,
  ReadonlySet<string> | 'all'
>([
  ['http://www.aiim.org/pdfua/ns/id/', 'all'],
  ['http://www.aiim.org/pdfa/ns/id/', 'all'],
  ['http://www.w3.org/ns/tdmrep/', 'all'],
  ['http://www.w3.org/ns/tdmrep#', 'all'],
  ['http://ns.adobe.com/xap/1.0/', new Set(['CreateDate', 'ModifyDate', 'MetadataDate'])],
]);

/** 指示されたら書き換える（指示されなければ運ぶ）プロパティ */
const INSTRUCTABLE: ReadonlyArray<{
  qname: string;
  uri: string;
  local: string;
  key: keyof XmpInstructed | null;
}> = [
  { qname: 'dc:title', uri: 'http://purl.org/dc/elements/1.1/', local: 'title', key: 'title' },
  { qname: 'dc:creator', uri: 'http://purl.org/dc/elements/1.1/', local: 'creator', key: 'author' },
  {
    qname: 'dc:description',
    uri: 'http://purl.org/dc/elements/1.1/',
    local: 'description',
    key: 'subject',
  },
  { qname: 'dc:language', uri: 'http://purl.org/dc/elements/1.1/', local: 'language', key: null },
  {
    qname: 'pdf:Keywords',
    uri: 'http://ns.adobe.com/pdf/1.3/',
    local: 'Keywords',
    key: 'keywords',
  },
  {
    qname: 'pdf:Producer',
    uri: 'http://ns.adobe.com/pdf/1.3/',
    local: 'Producer',
    key: 'producer',
  },
  {
    qname: 'xmp:CreatorTool',
    uri: 'http://ns.adobe.com/xap/1.0/',
    local: 'CreatorTool',
    key: 'creator',
  },
];

/** 書き手が拡張スキーマを自分で書く名前空間（`xmp-build.ts`） */
const OWN_SCHEMAS = new Set(['http://www.aiim.org/pdfua/ns/id/', 'http://www.w3.org/ns/tdmrep/']);

interface CarryPlan {
  /** 運ぶ（または書き換えて運ぶ）ので、作り直さないもの（`dc:title` など） */
  has(qname: string): boolean;
  /** 既存の XMP が `xmp:MetadataDate` を持っていた */
  hadMetadataDate: boolean;
  descriptions: string[];
  warnings: string[];
}

/**
 * 既存の XMP のうち、どれをそのまま運び、どれを作り直すかを決める。
 * 整形式で読めなければ何も運ばない（0.27.x と同じく作り直す）。
 */
function planCarry(text: string, instructed: XmpInstructed | undefined): CarryPlan {
  const kept = new Set<string>();
  const descriptions: string[] = [];
  const warnings: string[] = [];
  let hadMetadataDate = false;
  const props = readXmpProperties(text);
  for (const prop of props ?? []) {
    const regenerated = REGENERATED.get(prop.uri);
    if (regenerated === 'all' || regenerated?.has(prop.local)) {
      if (prop.local === 'MetadataDate') hadMetadataDate = true;
      continue;
    }
    if (prop.uri === 'http://www.aiim.org/pdfa/ns/extension/' && prop.local === 'schemas') {
      // 自分で書く拡張スキーマ（pdfuaid・tdm）以外の記述を運ぶ。運んだ名前空間の値を
      // PDF/A の検査が読めなくなる（ISO 19005-2/-3 6.6.2.3.1）のを防ぐ
      const items = (prop.schemaItems ?? []).filter((i) => !OWN_SCHEMAS.has(i.namespaceURI));
      if (items.length > 0) {
        const bag = `<pdfaExtension:schemas><rdf:Bag>${items.map((i) => i.xml).join('')}</rdf:Bag></pdfaExtension:schemas>`;
        descriptions.push(
          descriptionOf(bag, new Map([...prop.namespaces, ['pdfaExtension', prop.uri]])),
        );
      }
      continue;
    }
    const managed = INSTRUCTABLE.find((m) => m.uri === prop.uri && m.local === prop.local);
    const value = managed?.key ? instructed?.[managed.key] : undefined;
    if (managed !== undefined && value !== undefined) {
      // 言語の項目を持つ値（dc:title・dc:description）は x-default だけを書き換える
      if (prop.altItems !== undefined && prop.altItems.length > 0) {
        const replaced = replaceDefaultAltItem(prop, escapeXml(value));
        descriptions.push(descriptionOf(replaced.xml, prop.namespaces));
        kept.add(managed.qname);
        if (replaced.untouched.length > 0) {
          warnings.push(
            `${managed.qname} in XMP has entries in other languages (${replaced.untouched.join(', ')}); ` +
              'only the x-default entry was replaced, so those still hold the previous value.',
          );
        }
      }
      // それ以外（dc:creator の並び・pdf:Keywords など）は指示された値で作り直す
      continue;
    }
    if (managed !== undefined) kept.add(managed.qname);
    descriptions.push(descriptionOf(prop.xml, prop.namespaces));
  }
  return { has: (q) => kept.has(q), hadMetadataDate, descriptions, warnings };
}

/** 書き込みの上書き指定（既存 XMP の値より優先する） */
export interface XmpOverrides {
  pdfaPart?: number;
  pdfaConformance?: string;
  pdfaRev?: number;
  /** #4: TDMRep。`null` は既存の宣言を取り除く */
  tdmReservation?: 0 | 1 | null;
  tdmPolicy?: string | null;
}

export async function syncXmpWithInfo(
  editor: PdfDocumentEditor,
  /**
   * 既存 XMP の値より優先して書き込む宣言（B-8 の `ensure_pdfa` 用）。
   * 保持ではなく**上書き**なので、新たに PDF/A を名乗らせるときに使う。
   */
  overrides?: XmpOverrides,
  /**
   * 呼び出し側が書き換えを指示した値（`set_metadata` の引数）。既存の XMP の値より優先する。
   * 指示されていない値は既存の XMP のまま運ぶ（SPEC-WRITER-OUTPUT-VERSION-003）
   */
  instructed?: XmpInstructed,
): Promise<XmpSyncResult> {
  const none: XmpSyncResult = { updated: false, catalogTouched: false, warnings: [] };

  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw === undefined) return none;
  const catalog = await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict') return none;

  const raw = dictGetRaw(catalog, 'Metadata');
  if (raw === undefined || raw.kind === 'null') return none;

  const resolved = await editor.resolve(raw);
  if (resolved.kind !== 'stream') {
    return {
      ...none,
      warnings: [
        'The document has /Metadata but not in a readable form; XMP was left unchanged ' +
          'and may now disagree with the Info dictionary.',
      ],
    };
  }

  let text: string;
  try {
    const existing: CosStream = resolved;
    const bytes =
      dictGet(existing.dict, 'Filter') === undefined
        ? existing.raw
        : await decodeStream(existing, { resolve: (v: CosObject) => v });
    text = new TextDecoder().decode(bytes);
  } catch {
    return {
      ...none,
      warnings: [
        'The existing XMP stream could not be decoded; it was left unchanged ' +
          'and may now disagree with the Info dictionary.',
      ],
    };
  }

  const kept = facts(text);
  // part を上書きするなら、level と rev も**その宣言の一部**として一緒に決まる。
  // 既存値へのフォールバックを残すと、-3b から -4 へ載せ替えたときに
  // `pdfaid:conformance` が生き残り、conformance level を持たない -4 が level を名乗る。
  const redeclaring = overrides?.pdfaPart !== undefined;

  // SPEC-WRITER-OUTPUT-VERSION-003（#28）: 指示されていない値は、既存の XMP に書かれていた
  // とおりに運ぶ（言語の項目・並び・書き手の知らない名前空間を含めて）。
  // 既存の XMP に無い値だけを、指示された値か Info から作る
  const carry = planCarry(text, instructed);
  const fromInfo = async (key: string, value: string | undefined) =>
    value ?? (await infoText(editor, key));

  const packet = buildXmpPacket({
    // dc:title が既存の XMP に無いときだけ作る。PDF 2.0 の出力は Info に Title を置かない
    // （§14.3.3）ので、ここで Info しか見ないと題名を書いていない編集で dc:title が消える。
    // PDF/UA-1 §7.1・PDF/UA-2 §8.11.1 は dc:title を求める（SPEC-WRITER-PDFUA2-005）
    title: carry.has('dc:title')
      ? undefined
      : ((await fromInfo('Title', instructed?.title)) ?? kept.title),
    author: carry.has('dc:creator') ? undefined : await fromInfo('Author', instructed?.author),
    subject: carry.has('dc:description')
      ? undefined
      : await fromInfo('Subject', instructed?.subject),
    keywords: carry.has('pdf:Keywords')
      ? undefined
      : await fromInfo('Keywords', instructed?.keywords),
    // SPEC-WRITER-OUTPUT-VERSION-008（#49）: Info に Creator が無ければ書かない
    // （writer の名前を書くと、元の文書を作った処理系が writer であるかのように読める）
    creatorTool: carry.has('xmp:CreatorTool')
      ? null
      : (instructed?.creator ?? (await infoText(editor, 'Creator')) ?? null),
    ...(!carry.has('pdf:Producer') && instructed?.producer !== undefined
      ? { producer: instructed.producer }
      : {}),
    metadataDate: carry.hadMetadataDate,
    omitLanguage: carry.has('dc:language'),
    extraDescriptions: carry.descriptions,
    pdfuaPart: kept.pdfuaPart !== undefined ? Number(kept.pdfuaPart) : undefined,
    pdfuaRev: kept.pdfuaRev !== undefined ? Number(kept.pdfuaRev) : undefined,
    pdfaPart:
      overrides?.pdfaPart ?? (kept.pdfaPart !== undefined ? Number(kept.pdfaPart) : undefined),
    pdfaConformance: redeclaring ? overrides?.pdfaConformance : kept.pdfaConformance,
    pdfaRev: redeclaring
      ? overrides?.pdfaRev
      : kept.pdfaRev !== undefined
        ? Number(kept.pdfaRev)
        : undefined,
    lang: kept.lang,
    ...tdmOptions(kept, overrides),
    // W-6: 既存 XMP に xmp:CreateDate が無ければ Info の /CreationDate から補う
    createDate: kept.createDate ?? (await infoCreationDateIso(editor)),
    now: documentDate(editor),
  });

  const attached = await attachXmp(editor, packet);
  return {
    updated: true,
    ...(attached.ref !== undefined && !attached.catalogTouched ? { ref: attached.ref } : {}),
    catalogTouched: attached.catalogTouched,
    warnings: carry.warnings,
  };
}

/**
 * B-8: 文書に PDF/A 適合を**宣言**させる（veraPDF `6.6.4-1`）。
 *
 * 既存 XMP があれば `pdfaid` を**上書き**し、他の宣言（`pdfuaid:part` / `dc:language` /
 * `xmp:CreateDate`）は `syncXmpWithInfo` が保持する。XMP が無ければ Info と `/Lang` から
 * 最小の XMP を新規に作る —— `ensure_pdfa` は既存 PDF が対象なので、この枝は普通に起こる。
 *
 * **自称と実体は別物**（`specs/09 §4`）。ここが作るのは宣言だけで、適合の判定は veraPDF が下す。
 */
/**
 * #4: TDMRep の書き込み値を決める。override の `null` は取り除く、`undefined` は既存を保つ。
 * `policy` は `reservation` が無ければ書かない（Report の形に無い）。
 */
function tdmOptions(
  kept: { tdmReservation?: string; tdmPolicy?: string },
  overrides?: XmpOverrides,
): Pick<XmpOptions, 'tdmReservation' | 'tdmPolicy'> {
  const reservation =
    overrides?.tdmReservation === null
      ? undefined
      : (overrides?.tdmReservation ??
        (kept.tdmReservation !== undefined ? (Number(kept.tdmReservation) as 0 | 1) : undefined));
  const policy =
    overrides?.tdmPolicy === null ? undefined : (overrides?.tdmPolicy ?? kept.tdmPolicy);
  if (reservation === undefined) return {};
  return { tdmReservation: reservation, ...(policy !== undefined ? { tdmPolicy: policy } : {}) };
}

export async function declarePdfa(
  editor: PdfDocumentEditor,
  part: number,
  conformance: string | undefined,
  rev?: number,
  /** Info を XMP に移す値（PDF/A-4 は Info を外す。SPEC-WRITER-OUTPUT-VERSION-008） */
  instructed?: XmpInstructed,
): Promise<XmpSyncResult> {
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  const catalog = rootRaw === undefined ? COS_NULL : await editor.resolve(rootRaw);
  const hasMetadata = catalog.kind === 'dict' && dictGetRaw(catalog, 'Metadata') !== undefined;

  if (hasMetadata) {
    return syncXmpWithInfo(
      editor,
      {
        pdfaPart: part,
        ...(conformance !== undefined ? { pdfaConformance: conformance } : {}),
        ...(rev !== undefined ? { pdfaRev: rev } : {}),
      },
      instructed,
    );
  }

  return createXmpFromInfo(
    editor,
    {
      pdfaPart: part,
      ...(conformance !== undefined ? { pdfaConformance: conformance } : {}),
      ...(rev !== undefined ? { pdfaRev: rev } : {}),
    },
    instructed,
  );
}

/**
 * XMP を持たない文書に XMP を**新設**する。Info 辞書（Title / Author / Subject / Keywords）と
 * カタログの `/Lang`、Info の `/CreationDate`（W-6）を引き継ぎ、`extra` を重ねる。
 * `declarePdfa`（PDF/A 宣言）と `set_metadata` の TDMRep（#4）が共用する。
 */
export async function createXmpFromInfo(
  editor: PdfDocumentEditor,
  extra: Omit<XmpOptions, 'now' | 'createDate'>,
  /** 指示された値（Info より優先する。PDF 2.0 では Info に書かないので、ここで渡す） */
  instructed: XmpInstructed = {},
): Promise<XmpSyncResult> {
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  const catalog = rootRaw === undefined ? COS_NULL : await editor.resolve(rootRaw);
  const lang = catalog.kind === 'dict' ? textOf(dictGet(catalog, 'Lang')) : undefined;
  const infoRaw = dictGetRaw(editor.trailer(), 'Info');
  const info = infoRaw === undefined ? COS_NULL : await editor.resolve(infoRaw);
  const fromKey: Record<string, keyof XmpInstructed> = {
    Title: 'title',
    Author: 'author',
    Subject: 'subject',
    Keywords: 'keywords',
    Creator: 'creator',
  };
  const infoText = async (key: string): Promise<string | undefined> =>
    instructed[fromKey[key] as keyof XmpInstructed] ??
    (info.kind === 'dict'
      ? textOf(await editor.resolve(dictGet(info, key) ?? COS_NULL))
      : undefined);

  const attached = await writeXmpMetadata(editor, {
    ...((await infoText('Title')) !== undefined ? { title: await infoText('Title') } : {}),
    ...((await infoText('Author')) !== undefined ? { author: await infoText('Author') } : {}),
    ...((await infoText('Subject')) !== undefined ? { subject: await infoText('Subject') } : {}),
    ...((await infoText('Keywords')) !== undefined ? { keywords: await infoText('Keywords') } : {}),
    // SPEC-WRITER-OUTPUT-VERSION-008（#49）: Creator が無ければ xmp:CreatorTool を書かない
    creatorTool: (await infoText('Creator')) ?? null,
    ...(instructed.producer !== undefined ? { producer: instructed.producer } : {}),
    ...(lang !== undefined ? { lang } : {}),
    ...extra,
    // W-6: 既存 PDF に XMP を新設する経路。作成日時は Info の /CreationDate から引き継ぐ
    ...((await infoCreationDateIso(editor)) !== undefined
      ? { createDate: await infoCreationDateIso(editor) }
      : {}),
  });
  return {
    updated: true,
    ...(attached.ref !== undefined && !attached.catalogTouched ? { ref: attached.ref } : {}),
    catalogTouched: attached.catalogTouched,
    warnings: [],
  };
}
