/**
 * 入力バイト列の署名辞書の走査（SPEC-WRITER-COMMON-ERRORS-018・012。#45）。
 *
 * 0.36.x までは `/ByteRange` という 10 バイトがファイルのどこかにあるかだけを見ていた
 * （`containsSignature`）。それでは、全体を書き直されて `/ByteRange` が指すバイトが
 * もう残っていないファイルにも `preserveSignatures` を案内し、増分更新を足して
 * 「署名を保った」と読める応答を返していた（#45）。
 *
 * ここでは `/ByteRange` の後ろを整数の組の配列として読み、同じ辞書の `/SubFilter` を読み、
 * 配置がこのファイルの上で合うかを 3 つに分けて数える。
 *
 * **ダイジェストは計算しない**（SPEC-WRITER-COMMON-ERRORS-012）。署名の検証は
 * pdf-verify-mcp の `verify_signatures` の仕事で、ここが見るのは「`/ByteRange` が
 * このファイルの上で `/Contents` の 16 進文字列の前後を指しているか」までである。
 *
 * **数え方は 2 つある**（0.39.0 から。pdf-agent-stack#74）:
 *
 * - 暗号化されていない入力は、相互参照の間接オブジェクトのうち `/ByteRange` と `/Contents` を
 *   持つ辞書を数える（{@link countSignatureDictionaries}。0.40.0 から verify と同じ規則）。
 *   ファイル全体を読まずに済む
 * - 暗号化された入力は、バイト列の走査で読む（{@link countByteRanges}）。署名辞書の値は
 *   直接オブジェクトで（ISO 32000-2 §12.8.1 Table 255 の `/ByteRange`・`/Contents`）、
 *   `/SubFilter` は名前なので、鍵を導けない文書でも平文のまま現れる（§7.6.2 が暗号化するのは
 *   文字列とストリームだけ）。オブジェクトストリームに入った署名辞書（§7.5.7）はこの走査では
 *   見えない。読み口を渡せば 64 KiB の塊で読む
 *
 * ⚠️ 辞書の境界は `<<` と `>>` の入れ子を数えて決める。辞書の前を逆向きに歩く区間では
 * リテラル文字列の中の `<<` / `>>` を区別しない —— 署名辞書の `/Name`・`/Reason` などの
 * 文字列にこれが入っていると、`/SubFilter` を読み損ねて `notChecked` に数えることがある
 * （`fits` を `doesNotFit` と取り違えることはない）。
 */

import {
  ByteCursor,
  type ByteInput,
  type ByteSource,
  type CosObject,
  dictGet,
  type PdfDocumentEditor,
  parseObject,
  TokenReader,
} from 'normativepdf';
import { isFileChanged } from '../errors.js';

/** `/ByteRange` の配列を、このファイルの上での配置で分けた数（SPEC-WRITER-COMMON-ERRORS-018） */
export interface ByteRangeCounts {
  /** 整数の組の配列として読めた `/ByteRange` の数 */
  readonly found: number;
  /** `/Contents` の 16 進文字列の前後（`<` と `>`）を指している配列の数 */
  readonly fits: number;
  /** ファイルの外を指すか、`<` と `>` の位置が合わない配列の数 */
  readonly doesNotFit: number;
  /** SubFilter が判定の対象外で、範囲がファイルの中に収まる配列の数 */
  readonly notChecked: number;
}

/** 配列 1 つの判定 */
export type ByteRangePlacement = 'fits' | 'doesNotFit' | 'notChecked';

/** 走査で見つけた配列 1 つ */
export interface ByteRangeEntry {
  /** `/ByteRange` の `/` のバイト位置 */
  readonly offset: number;
  /** 開始位置と長さの組を並べたもの */
  readonly ranges: readonly number[];
  /** 同じ辞書の `/SubFilter`（`/` を除いた名前）。読めなければ undefined */
  readonly subFilter: string | undefined;
  readonly placement: ByteRangePlacement;
}

/**
 * `<` と `>` の位置で判定する SubFilter（SPEC-WRITER-COMMON-ERRORS-012）。
 *
 * - `adbe.pkcs7.detached`・`adbe.pkcs7.sha1`: ISO 32000-2 §12.8.3.3.1
 * - `ETSI.CAdES.detached`: §12.8.3.4.2、ETSI EN 319 142-1 §6.3 k
 * - `ETSI.RFC3161`: §12.8.5.2、ETSI EN 319 142-1 §5.4.3
 */
const CHECKED_SUB_FILTERS: ReadonlySet<string> = new Set([
  'adbe.pkcs7.detached',
  'adbe.pkcs7.sha1',
  'ETSI.CAdES.detached',
  'ETSI.RFC3161',
]);

const NEEDLE = Buffer.from('/ByteRange', 'latin1');
const SUB_FILTER = '/SubFilter';

const LT = 0x3c; // <
const GT = 0x3e; // >
const LPAREN = 0x28;
const RPAREN = 0x29;
const BACKSLASH = 0x5c;
const PERCENT = 0x25;
const SLASH = 0x2f;

/** 走査の塊の大きさ（SPEC-WRITER-COMMON-ERRORS-018: 65,536 バイト以下で読む） */
const SCAN_CHUNK = 64 * 1024;

/**
 * 走査が見るバイト列。ファイル全体の `Uint8Array` と、範囲ごとに読む読み口
 * （`ByteSource`）の両方を同じ関数で扱うための形。
 */
export interface ByteView {
  readonly length: number;
  /** 位置 `i` のバイト。範囲の外は undefined */
  at(i: number): number | undefined;
  /** `[start, end)` のバイト列（範囲の外は切り詰める） */
  slice(start: number, end: number): Uint8Array;
}

/** ファイル全体の `Uint8Array` を走査の形にする */
export function viewOfBytes(bytes: Uint8Array): ByteView {
  return {
    length: bytes.length,
    at: (i) => bytes[i],
    slice: (start, end) => bytes.subarray(Math.max(0, start), Math.min(bytes.length, end)),
  };
}

/**
 * 読み口（`ByteSource`）を走査の形にする。1 バイトずつの読みは、最後に読んだ塊を
 * 覚えておいてそこから返す（読み口の `read` を毎回呼ばない）。
 */
export function viewOfSource(source: ByteSource): ByteView {
  let blockStart = -1;
  let block: Uint8Array = new Uint8Array(0);
  return {
    length: source.length,
    at(i) {
      if (i < 0 || i >= source.length) return undefined;
      if (i < blockStart || i >= blockStart + block.length) {
        blockStart = Math.floor(i / SCAN_CHUNK) * SCAN_CHUNK;
        block = source.read(blockStart, Math.min(source.length, blockStart + SCAN_CHUNK));
      }
      return block[i - blockStart];
    },
    slice(start, end) {
      const s = Math.max(0, start);
      const e = Math.min(source.length, end);
      return e > s ? source.read(s, e) : new Uint8Array(0);
    },
  };
}

/** §7.2.3 の空白文字 */
function isWhite(b: number | undefined): boolean {
  return b === 0x00 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d || b === 0x20;
}

/** §7.2.3 の区切り文字 */
function isDelimiter(b: number | undefined): boolean {
  return (
    b === LPAREN ||
    b === RPAREN ||
    b === LT ||
    b === GT ||
    b === 0x5b ||
    b === 0x5d ||
    b === 0x7b ||
    b === 0x7d ||
    b === SLASH ||
    b === PERCENT
  );
}

function isDigit(b: number | undefined): boolean {
  return b !== undefined && b >= 0x30 && b <= 0x39;
}

/** 空白とコメント（§7.2.4）を飛ばした位置 */
function skipWhite(v: ByteView, at: number): number {
  let i = at;
  while (i < v.length) {
    const b = v.at(i);
    if (isWhite(b)) {
      i++;
    } else if (b === PERCENT) {
      while (i < v.length && v.at(i) !== 0x0a && v.at(i) !== 0x0d) i++;
    } else {
      break;
    }
  }
  return i;
}

/**
 * `at` から `[ 整数 整数 … ]` を読む。整数の組の配列として読めなければ undefined
 * （SPEC-WRITER-COMMON-ERRORS-018）。
 */
function readIntPairArray(v: ByteView, at: number): number[] | undefined {
  let i = skipWhite(v, at);
  if (v.at(i) !== 0x5b) return undefined; // [
  i++;
  const values: number[] = [];
  for (;;) {
    i = skipWhite(v, i);
    if (i >= v.length) return undefined;
    if (v.at(i) === 0x5d) break; // ]
    if (!isDigit(v.at(i))) return undefined;
    let value = 0;
    while (isDigit(v.at(i))) {
      value = value * 10 + ((v.at(i) as number) - 0x30);
      i++;
    }
    if (!Number.isSafeInteger(value)) return undefined;
    // 整数の直後は空白か区切り文字（`1.5` や `12abc` は整数ではない）
    const next = v.at(i);
    if (!isWhite(next) && !isDelimiter(next) && next !== 0x5d) return undefined;
    values.push(value);
  }
  if (values.length === 0 || values.length % 2 !== 0) return undefined;
  return values;
}

/** `at` から逆向きに歩き、`at` を含む辞書の `<<` の位置を返す。見つからなければ -1 */
function findDictStart(v: ByteView, at: number): number {
  let depth = 0;
  for (let i = at - 1; i > 0; i--) {
    const b = v.at(i);
    if (b === GT && v.at(i - 1) === GT) {
      depth++;
      i--;
    } else if (b === LT && v.at(i - 1) === LT) {
      if (depth === 0) return i - 1;
      depth--;
      i--;
    }
  }
  return -1;
}

/** `(` の位置からリテラル文字列（§7.3.4.2）を飛ばし、`)` の次の位置を返す */
function skipLiteralString(v: ByteView, at: number): number {
  let depth = 0;
  let i = at;
  while (i < v.length) {
    const b = v.at(i);
    if (b === BACKSLASH) {
      i += 2;
      continue;
    }
    if (b === LPAREN) depth++;
    else if (b === RPAREN) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return i;
}

/** `/` の位置から名前（§7.3.5）を読む。返すのは `/` を除いた名前と、その次の位置 */
function readName(v: ByteView, at: number): { name: string; next: number } {
  let i = at + 1;
  while (i < v.length && !isWhite(v.at(i)) && !isDelimiter(v.at(i))) i++;
  const raw = Buffer.from(v.slice(at + 1, i)).toString('latin1');
  // §7.3.5: `#` に続く 16 進 2 桁は 1 バイト
  const name = raw.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
  return { name, next: i };
}

/**
 * `<<` の位置から辞書を前向きに歩き、深さ 1 の `/SubFilter` の値を返す。
 * 文字列・16 進文字列・コメントの中は見ない。
 */
function readSubFilter(v: ByteView, start: number): string | undefined {
  let depth = 0;
  let i = start;
  while (i < v.length) {
    const b = v.at(i);
    if (b === LT && v.at(i + 1) === LT) {
      depth++;
      i += 2;
    } else if (b === GT && v.at(i + 1) === GT) {
      depth--;
      i += 2;
      if (depth === 0) return undefined;
    } else if (b === LT) {
      // 16 進文字列（§7.3.4.3）
      while (i < v.length && v.at(i) !== GT) i++;
      i++;
    } else if (b === LPAREN) {
      i = skipLiteralString(v, i);
    } else if (b === PERCENT) {
      i = skipWhite(v, i);
    } else if (b === SLASH) {
      const { name, next } = readName(v, i);
      i = next;
      if (depth === 1 && `/${name}` === SUB_FILTER) {
        const valueAt = skipWhite(v, i);
        if (v.at(valueAt) !== SLASH) return undefined;
        return readName(v, valueAt).name;
      }
    } else {
      i++;
    }
  }
  return undefined;
}

/** 配列 1 つの配置を判定する（SPEC-WRITER-COMMON-ERRORS-012） */
function placementOf(
  v: ByteView,
  ranges: readonly number[],
  subFilter: string | undefined,
): ByteRangePlacement {
  // 1. どれかの組がファイルの外を指す（§12.8.1、Table 255）
  for (let k = 0; k < ranges.length; k += 2) {
    if ((ranges[k] as number) + (ranges[k + 1] as number) > v.length) return 'doesNotFit';
  }
  // 2. 判定の対象の SubFilter で、組が 2 つ
  if (subFilter !== undefined && CHECKED_SUB_FILTERS.has(subFilter) && ranges.length === 4) {
    const [a0, a1, b0] = ranges as [number, number, number, number];
    // 🔴 b0 + b1 がファイルの長さと等しいことは求めない（§12.8.1 の複数の署名。
    //    後の署名や増分更新が後ろに続く）
    return v.at(a0 + a1) === LT && b0 >= 1 && v.at(b0 - 1) === GT ? 'fits' : 'doesNotFit';
  }
  // 3. それ以外
  return 'notChecked';
}

/** `/ByteRange` という 10 バイトの位置を、塊ごとに読みながら前から順に返す */
function* needleOffsets(v: ByteView): Generator<number> {
  const overlap = NEEDLE.length - 1;
  for (let start = 0; start < v.length; start += SCAN_CHUNK) {
    const chunk = Buffer.from(v.slice(start, start + SCAN_CHUNK + overlap));
    let from = 0;
    for (;;) {
      const hit = chunk.indexOf(NEEDLE, from);
      // 塊の後ろの重なりで見つけたものは、次の塊で見つける
      if (hit < 0 || hit >= SCAN_CHUNK) break;
      yield start + hit;
      from = hit + 1;
    }
  }
}

/**
 * 入力のバイト列から `/ByteRange` の配列を拾い、1 つずつ配置を判定する。
 * 読み口を渡したときは、65,536 バイト以下の塊で読む（SPEC-WRITER-COMMON-ERRORS-018）。
 */
export function scanByteRangeEntries(input: Uint8Array | ByteView): ByteRangeEntry[] {
  const v = input instanceof Uint8Array ? viewOfBytes(input) : input;
  const entries: ByteRangeEntry[] = [];
  for (const offset of needleOffsets(v)) {
    const after = offset + NEEDLE.length;
    // `/ByteRangeX` のような別の名前は数えない
    if (!isWhite(v.at(after)) && !isDelimiter(v.at(after))) continue;
    const ranges = readIntPairArray(v, after);
    if (ranges === undefined) continue;
    const dictStart = findDictStart(v, offset);
    const subFilter = dictStart < 0 ? undefined : readSubFilter(v, dictStart);
    entries.push({ offset, ranges, subFilter, placement: placementOf(v, ranges, subFilter) });
  }
  return entries;
}

function tally(placements: readonly ByteRangePlacement[]): ByteRangeCounts {
  let fits = 0;
  let doesNotFit = 0;
  let notChecked = 0;
  for (const placement of placements) {
    if (placement === 'fits') fits++;
    else if (placement === 'doesNotFit') doesNotFit++;
    else notChecked++;
  }
  return { found: placements.length, fits, doesNotFit, notChecked };
}

/**
 * バイト列の走査で `/ByteRange` の配列を、配置で分けて数える。
 *
 * 使うのは 2 か所: 暗号化された入力（SPEC-WRITER-COMMON-ERRORS-018。フィールドを辿れない
 * 文書がある）と、ページを複製した出力の数え直し（014。出力はオブジェクトストリームを
 * 使わないので走査で見える）。
 */
export function countByteRanges(input: Uint8Array | ByteView): ByteRangeCounts {
  return tally(scanByteRangeEntries(input).map((entry) => entry.placement));
}

/** `/ByteRange` の値を整数の組の配列として読む。読めなければ undefined（018） */
function intPairs(value: CosObject): number[] | undefined {
  if (value.kind !== 'array' || value.items.length === 0 || value.items.length % 2 !== 0) {
    return undefined;
  }
  const out: number[] = [];
  for (const item of value.items) {
    if (item.kind !== 'integer' || !Number.isSafeInteger(item.value) || item.value < 0) {
      return undefined;
    }
    out.push(item.value);
  }
  return out;
}

/**
 * 暗号化されていない入力の署名辞書を、相互参照の間接オブジェクトから数える
 * （SPEC-WRITER-COMMON-ERRORS-018。pdf-verify-mcp 0.41.0 の `verify_signatures` と同じ規則）。
 *
 * 相互参照に載る間接オブジェクト（オブジェクトストリームの中のものを含む）のうち、
 * `/ByteRange` と `/Contents` を両方持つ辞書を署名辞書とする。`/AcroForm` は見ない —
 * `/AcroForm` の無い文書のページ上の署名フィールドの署名辞書も、どのフィールドからも
 * 指されない署名辞書も、verify は署名として報告するので、ここでも数える
 * （0.39.0 は `/AcroForm` の `/Fields` から辿っていて、どちらも数えなかった）。
 *
 * ファイルの中にあるオブジェクト（相互参照の種類 1）は、先頭の辞書だけを字句として読み、
 * ストリームの中身は読まない。2 つの鍵を持つものだけを `getObject` で読む。辞書の鍵は名前で、
 * 字句として読めば足りる。先頭を読めなかったものは `getObject` に任せる（verify の
 * `dictsWithKeys` と同じ）。オブジェクトストリームの中のもの（種類 2）はストリームでは
 * ないので、そのまま読む。
 *
 * コメントや内容ストリームの中の `/ByteRange` という文字列は間接オブジェクトの辞書では
 * ないので数えない。`editor` は、鎖が切れた文書では回復した相互参照を持つもの
 * （`edit-open.ts` の `guardSignatures`）。
 */
export async function countSignatureDictionaries(
  editor: PdfDocumentEditor,
  view: ByteView,
): Promise<ByteRangeCounts> {
  const doc = editor.base;
  const placements: ByteRangePlacement[] = [];
  const candidates: Array<{ objectNumber: number; generation: number; offset: number }> = [];
  for (const [objectNumber, entry] of doc.xref) {
    if (objectNumber === 0) continue;
    if (entry.type === 'in-use') {
      candidates.push({ objectNumber, generation: entry.generation, offset: entry.offset });
    } else if (entry.type === 'compressed') {
      candidates.push({ objectNumber, generation: 0, offset: Number.POSITIVE_INFINITY });
    }
  }
  // ファイルの中のものは位置の順に読む（読み口の塊を前から順に使う）
  candidates.sort((x, y) => x.offset - y.offset || x.objectNumber - y.objectNumber);

  for (const { objectNumber, generation, offset } of candidates) {
    if (Number.isFinite(offset) && !headHasSignatureKeys(doc.input, doc.origin + offset)) continue;
    let object: CosObject;
    try {
      object = await doc.getObject(objectNumber, generation);
    } catch (error) {
      if (isFileChanged(error)) throw error;
      continue; // 読めなかったものは数えない（verify と同じ）
    }
    if (object.kind !== 'dict') continue;
    if (dictGet(object, 'ByteRange') === undefined || dictGet(object, 'Contents') === undefined) {
      continue;
    }
    const ranges = intPairs(await doc.resolve(dictGet(object, 'ByteRange') ?? NULL));
    if (ranges === undefined) continue;
    const sf = await doc.resolve(dictGet(object, 'SubFilter') ?? NULL);
    placements.push(placementOf(view, ranges, sf.kind === 'name' ? sf.value : undefined));
  }
  return tally(placements);
}

/** 位置 `at` の間接オブジェクトが、`/ByteRange` と `/Contents` を持つ辞書でありうるか */
function headHasSignatureKeys(input: ByteInput, at: number): boolean {
  try {
    const reader = new TokenReader(new ByteCursor(input, at));
    reader.take(); // object number
    reader.take(); // generation
    reader.take(); // obj
    const head = parseObject(reader);
    return (
      head.kind === 'dict' &&
      dictGet(head, 'ByteRange') !== undefined &&
      dictGet(head, 'Contents') !== undefined
    );
  } catch (error) {
    if (isFileChanged(error)) throw error;
    return true;
  }
}

const NULL: CosObject = { kind: 'null' };

/** 「N of the M /ByteRange arrays」。M が 1 のときは「the only /ByteRange array」 */
function ofArrays(n: number, found: number): string {
  if (found === 1) return 'The only /ByteRange array';
  return `${n} of the ${found} /ByteRange arrays`;
}

function dictionaries(n: number): string {
  return `${n} signature dictionar${n === 1 ? 'y' : 'ies'}`;
}

/**
 * `preserveSignatures` の成功の応答に載せる文（SPEC-WRITER-COMMON-ERRORS-013・015）。
 * すべての配列が合う文書には何も載せない。
 *
 * 🔴 署名が有効であるとは書かない。書けるのは「既存のバイトを書き換えずに追記した」ことと、
 *    検証は pdf-verify-mcp が行うことまで（SPEC-WRITER-COMMON-ERRORS-015）
 */
export function appendedWarnings(counts: ByteRangeCounts): string[] {
  const warnings: string[] = [];
  if (counts.doesNotFit > 0) {
    warnings.push(
      `${ofArrays(counts.doesNotFit, counts.found)} in the input ${counts.doesNotFit === 1 ? 'does' : 'do'} not fit this ` +
        `file: ${counts.doesNotFit === 1 ? 'it points' : 'they point'} outside it or not at the < and > around /Contents (ISO 32000-2 §12.8.1). ` +
        'The incremental update was appended without changing existing bytes, and it does not ' +
        `change ${counts.doesNotFit === 1 ? 'that array' : 'those arrays'}. pdf-verify-mcp (verify_signatures) checks the signatures.`,
    );
  }
  if (counts.notChecked > 0) {
    warnings.push(
      `${ofArrays(counts.notChecked, counts.found)} in the input ${counts.notChecked === 1 ? 'was' : 'were'} not checked ` +
        `against the < and > around /Contents, because ${counts.notChecked === 1 ? 'its' : 'their'} /SubFilter is not one this server ` +
        `checks (only that ${counts.notChecked === 1 ? 'it points' : 'they point'} inside the file). pdf-verify-mcp (verify_signatures) checks ` +
        'the signatures.',
    );
  }
  return warnings;
}

/**
 * ファイル全体を書き直した成功の応答に載せる文（SPEC-WRITER-COMMON-ERRORS-014）。
 * 署名辞書は出力にそのまま残り、`/ByteRange` の値は書き直す前のファイルを指したままになる。
 */
export function rewrittenWarnings(remaining: number): string[] {
  if (remaining === 0) return [];
  return [
    remaining === 1
      ? 'The whole file was rewritten (allowBreakingSignatures), and 1 signature dictionary ' +
        '(/ByteRange) remains in the output as it was. Its /ByteRange value describes the input ' +
        'file, not this output, so this rewrite has invalidated the signature it holds.'
      : `The whole file was rewritten (allowBreakingSignatures), and ${dictionaries(remaining)} ` +
        '(/ByteRange) remain in the output as they were. Their /ByteRange values describe the input ' +
        'file, not this output, so this rewrite has invalidated the signatures they hold.',
  ];
}
