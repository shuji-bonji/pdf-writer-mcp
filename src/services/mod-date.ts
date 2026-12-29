/**
 * 編集の出口で「最後に変更した日時」を書く —— Info の `/ModDate` と XMP の `xmp:ModifyDate`。
 *
 * | 要件 | 何を言っているか |
 * |---|---|
 * | R-14.3.4-5（shall） | 更新日時を Info と XMP の両方に書くなら、完全に等価にする |
 * | Table 349 | `ModDate` は catalog に `PieceInfo` があるときだけ必須。それ以外は任意 |
 * | veraPDF PDF/A-1 `6.7.3-8` | Info の `ModDate` と `xmp:ModifyDate` が違うと不適合 |
 * | veraPDF PDF/A-4 `6.1.3-4` | `PieceInfo` が無ければ、トレーラに `/Info` があってはならない |
 *
 * 0.45.0 までは、どの出口も `touchModDate` で `/ModDate` だけを書いていた。XMP を合わせるのは
 * `set_metadata`・ページ操作・`ensure_pdfa` の経路だけだったので、ほかのツールの出力は
 * `/ModDate` と `xmp:ModifyDate` が食い違った（#101）。PDF/A-4 の文書では、`ensure_pdfa` が
 * 外した Info を、次の編集がまた作っていた（#110）。
 *
 * 🔴 **XMP のパケットは作り直さない。** 置き換えるのは `xmp:ModifyDate` と `xmp:MetadataDate` の
 * 値だけで、ほかのバイトは入力のまま運ぶ（SPEC-WRITER-OUTPUT-VERSION-011）。`syncXmpWithInfo` を
 * 呼ぶと、Info にあって XMP に無い値（題名など）まで XMP に足され、日時を合わせる以上の変更になる。
 *
 * 🔴 **認証署名（DocMDP）つきの文書でも同じに書く。** ISO 32000-2 Table 257 は Info にも XMP にも
 * 触れておらず、この場合に日時を進めてよいとも、いけないとも書いていない。条文の要求ではなく、
 * writer の方針である（本人の決定 2026-12-29。変更 `sync-xmp-modify-date` の proposal.md）。
 */

import {
  type CosObject,
  decodeStream,
  dictGet,
  dictGetRaw,
  type PdfDocumentEditor,
} from 'normativepdf';
import { name, stream, textString } from './cos.js';
import { setInfoEntries } from './info-dict.js';
import { pdfDate } from './pdf-date.js';

/** XMP の基本スキーマの名前空間（`xmp:ModifyDate`・`xmp:MetadataDate` が属する） */
const XMP_NAMESPACE = 'http://ns.adobe.com/xap/1.0/';

/** XMP の日時の形（`xmp-build.ts` が書く形と同じ。秒まで・UTC） */
function xmpDate(when: Date): string {
  return when.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** 正規表現に入れる文字列を、そのままの文字として扱わせる */
function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * パケットの中で `http://ns.adobe.com/xap/1.0/` に結び付けられた接頭辞。
 * ふつうは `xmp` だが、古い処理系は `xap` と書く。宣言が見つからなければ `xmp` と見なす。
 */
function xmpPrefixes(packet: string): string[] {
  const found = new Set<string>();
  const pattern = new RegExp(
    `xmlns:([A-Za-z_][\\w.-]*)\\s*=\\s*(["'])${literal(XMP_NAMESPACE)}\\2`,
    'g',
  );
  for (const match of packet.matchAll(pattern)) found.add(match[1] as string);
  return found.size > 0 ? [...found] : ['xmp'];
}

/** `prefix:local` の値を、要素の形と属性の形の両方で `value` に置き換える。置き換えた数も返す */
function replaceProperty(
  packet: string,
  prefixes: readonly string[],
  local: string,
  value: string,
): { packet: string; count: number } {
  let count = 0;
  let next = packet;
  for (const prefix of prefixes) {
    const qname = literal(`${prefix}:${local}`);
    // 要素の形: <xmp:ModifyDate>…</xmp:ModifyDate>
    next = next.replace(
      new RegExp(`(<${qname}(?:\\s[^>]*)?>)[^<]*(</${qname}\\s*>)`, 'g'),
      (_all, open: string, close: string) => {
        count += 1;
        return `${open}${value}${close}`;
      },
    );
    // 属性の形: xmp:ModifyDate="…"（`rdf:Description` の属性。pyHanko が署名のときにこの形へ書き直す）
    next = next.replace(
      new RegExp(`(\\s${qname}\\s*=\\s*)(["'])[^"']*\\2`, 'g'),
      (_all, head: string, quote: string) => {
        count += 1;
        return `${head}${quote}${value}${quote}`;
      },
    );
  }
  return { packet: next, count };
}

/**
 * パケットの更新日時を `when` にした文字列を返す。
 *
 * - `xmp:ModifyDate` があれば値を置き換え、無ければ `</rdf:RDF>` の直前に
 *   `rdf:Description` を 1 つ足す（既にある要素は書き換えない）
 * - `xmp:MetadataDate` は、既にあるときだけ値を置き換える（無ければ足さない）
 * - `rdf:RDF` の閉じタグが見つからず、足す場所が決まらないときは `null`
 */
export function withModifyDate(packet: string, when: Date): string | null {
  const value = xmpDate(when);
  const prefixes = xmpPrefixes(packet);
  const modified = replaceProperty(packet, prefixes, 'ModifyDate', value);
  let next = modified.packet;
  if (modified.count === 0) {
    const closing = /<\/([A-Za-z_][\w.-]*):RDF\s*>/.exec(next);
    if (closing === null) return null;
    const rdf = closing[1] as string;
    const added =
      `<${rdf}:Description ${rdf}:about="" xmlns:xmp="${XMP_NAMESPACE}">\n` +
      `      <xmp:ModifyDate>${value}</xmp:ModifyDate>\n` +
      `    </${rdf}:Description>\n  `;
    next = next.slice(0, closing.index) + added + next.slice(closing.index);
  }
  return replaceProperty(next, prefixes, 'MetadataDate', value).packet;
}

const UNREADABLE_WARNING =
  'The document has XMP metadata (/Metadata), but it could not be read, so xmp:ModifyDate was ' +
  'not updated and the XMP was left as it was. It may now disagree with /ModDate in the Info ' +
  'dictionary (ISO 32000-2 §14.3.4).';

/**
 * 文書の XMP の `xmp:ModifyDate` を `when` にする。XMP が無ければ何もしない
 * （`/Metadata` を作らない）。合わせられなかったときは、警告の文を返す
 * （SPEC-WRITER-OUTPUT-VERSION-012）。
 */
async function touchXmpModifyDate(editor: PdfDocumentEditor, when: Date): Promise<string[]> {
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw === undefined) return [];
  const catalog = await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict') return [];
  const raw = dictGetRaw(catalog, 'Metadata');
  if (raw === undefined || raw.kind === 'null') return [];
  // 直接オブジェクトのストリームは無い（R-7.3.8.1-5）。番号が無ければ差し替える先が無い
  if (raw.kind !== 'ref') return [UNREADABLE_WARNING];

  const existing = await editor.resolve(raw);
  if (existing.kind !== 'stream') return [UNREADABLE_WARNING];

  let packet: string;
  try {
    const bytes =
      dictGet(existing.dict, 'Filter') === undefined
        ? existing.raw
        : await decodeStream(existing, { resolve: (v: CosObject) => v });
    // UTF-8 として読めないもの（UTF-16 のパケットなど）は、書き換えると壊すので触らない
    packet = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return [UNREADABLE_WARNING];
  }

  const next = withModifyDate(packet, when);
  if (next === null) return [UNREADABLE_WARNING];
  // 同じ時刻が既に書いてある（`set_metadata`・`ensure_pdfa` の経路）なら、オブジェクトに触らない
  if (next === packet) return [];

  editor.set(
    raw.objectNumber,
    stream(
      [
        ['Type', name('Metadata')],
        ['Subtype', name('XML')],
      ],
      new TextEncoder().encode(next),
    ),
    raw.generationNumber,
  );
  return [];
}

/** パケットが PDF/A-4 を名乗っているか（`pdfaid:part` が 4。要素の形・属性の形） */
function declaresPdfa4(packet: string): boolean {
  return (
    /<pdfaid:part>\s*4\s*<\/pdfaid:part>/.test(packet) ||
    /\spdfaid:part\s*=\s*["']4["']/.test(packet)
  );
}

/**
 * この文書に Info 辞書を作ってはいけないか（SPEC-WRITER-OUTPUT-VERSION-013）。
 *
 * PDF/A-4 を名乗っていて、catalog に `/PieceInfo` が無く、トレーラに `/Info` が無いとき。
 * 既に `/Info` がある文書は、その状態を変えない（外すのは `ensure_pdfa` の仕事である）。
 */
async function mustNotCreateInfo(editor: PdfDocumentEditor): Promise<boolean> {
  const infoRaw = dictGetRaw(editor.trailer(), 'Info');
  if (infoRaw !== undefined && infoRaw.kind !== 'null') return false;
  const rootRaw = dictGetRaw(editor.trailer(), 'Root');
  if (rootRaw === undefined) return false;
  const catalog = await editor.resolve(rootRaw);
  if (catalog.kind !== 'dict') return false;
  if (dictGet(catalog, 'PieceInfo') !== undefined) return false;
  const raw = dictGetRaw(catalog, 'Metadata');
  if (raw === undefined || raw.kind === 'null') return false;
  const metadata = await editor.resolve(raw);
  if (metadata.kind !== 'stream') return false;
  try {
    const bytes =
      dictGet(metadata.dict, 'Filter') === undefined
        ? metadata.raw
        : await decodeStream(metadata, { resolve: (v: CosObject) => v });
    return declaresPdfa4(new TextDecoder().decode(bytes));
  } catch {
    return false;
  }
}

/**
 * `/Info` の `/ModDate` を今の時刻にする（§14.3.3 Table 349）。
 *
 * `/Info` がトレーラに無ければ作る。間接参照ならその番号を差し替え、
 * 直接オブジェクトならトレーラの項目ごと差し替える —— どちらの形も §7.5.5 は許している。
 */
export async function touchModDate(editor: PdfDocumentEditor, when: Date): Promise<void> {
  await setInfoEntries(editor, [['ModDate', textString(pdfDate(when))]]);
}

/**
 * 編集の出口で、更新日時を `when` にする。警告の文を返す。
 *
 * - Info の `/ModDate` を書く（PDF/A-4 で Info を作ってはいけない文書を除く）
 * - XMP があれば `xmp:ModifyDate` を同じ時刻にする
 */
export async function touchModificationDate(
  editor: PdfDocumentEditor,
  when: Date,
): Promise<string[]> {
  if (!(await mustNotCreateInfo(editor))) await touchModDate(editor, when);
  return touchXmpModifyDate(editor, when);
}
