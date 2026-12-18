/**
 * 入力バイト列の署名辞書の走査（SPEC-WRITER-COMMON-ERRORS-011・012。#45）。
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
 * **バイト列の走査で読む理由:** 署名辞書の値は直接オブジェクトで（ISO 32000-2 §12.8.1
 * Table 255 の `/ByteRange`・`/Contents`）、`/SubFilter` は名前なので、暗号化された文書でも
 * 平文のまま現れる（§7.6.2 が暗号化するのは文字列とストリームだけ）。オブジェクトストリームに
 * 入った署名辞書（§7.5.7）はこの走査では見えない。
 *
 * ⚠️ 辞書の境界は `<<` と `>>` の入れ子を数えて決める。辞書の前を逆向きに歩く区間では
 * リテラル文字列の中の `<<` / `>>` を区別しない —— 署名辞書の `/Name`・`/Reason` などの
 * 文字列にこれが入っていると、`/SubFilter` を読み損ねて `notChecked` に数えることがある
 * （`fits` を `doesNotFit` と取り違えることはない）。
 */

/** `/ByteRange` の配列を、このファイルの上での配置で分けた数（SPEC-WRITER-COMMON-ERRORS-011） */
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
function skipWhite(bytes: Uint8Array, at: number): number {
  let i = at;
  while (i < bytes.length) {
    const b = bytes[i];
    if (isWhite(b)) {
      i++;
    } else if (b === PERCENT) {
      while (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    } else {
      break;
    }
  }
  return i;
}

/**
 * `at` から `[ 整数 整数 … ]` を読む。整数の組の配列として読めなければ undefined
 * （SPEC-WRITER-COMMON-ERRORS-011）。
 */
function readIntPairArray(bytes: Uint8Array, at: number): number[] | undefined {
  let i = skipWhite(bytes, at);
  if (bytes[i] !== 0x5b) return undefined; // [
  i++;
  const values: number[] = [];
  for (;;) {
    i = skipWhite(bytes, i);
    if (i >= bytes.length) return undefined;
    if (bytes[i] === 0x5d) break; // ]
    if (!isDigit(bytes[i])) return undefined;
    let value = 0;
    while (isDigit(bytes[i])) {
      value = value * 10 + ((bytes[i] as number) - 0x30);
      i++;
    }
    if (!Number.isSafeInteger(value)) return undefined;
    // 整数の直後は空白か区切り文字（`1.5` や `12abc` は整数ではない）
    if (!isWhite(bytes[i]) && !isDelimiter(bytes[i]) && bytes[i] !== 0x5d) return undefined;
    values.push(value);
  }
  if (values.length === 0 || values.length % 2 !== 0) return undefined;
  return values;
}

/** `at` から逆向きに歩き、`at` を含む辞書の `<<` の位置を返す。見つからなければ -1 */
function findDictStart(bytes: Uint8Array, at: number): number {
  let depth = 0;
  for (let i = at - 1; i > 0; i--) {
    if (bytes[i] === GT && bytes[i - 1] === GT) {
      depth++;
      i--;
    } else if (bytes[i] === LT && bytes[i - 1] === LT) {
      if (depth === 0) return i - 1;
      depth--;
      i--;
    }
  }
  return -1;
}

/** `(` の位置からリテラル文字列（§7.3.4.2）を飛ばし、`)` の次の位置を返す */
function skipLiteralString(bytes: Uint8Array, at: number): number {
  let depth = 0;
  let i = at;
  while (i < bytes.length) {
    const b = bytes[i];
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
function readName(bytes: Uint8Array, at: number): { name: string; next: number } {
  let i = at + 1;
  while (i < bytes.length && !isWhite(bytes[i]) && !isDelimiter(bytes[i])) i++;
  const raw = Buffer.from(bytes.subarray(at + 1, i)).toString('latin1');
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
function readSubFilter(bytes: Uint8Array, start: number): string | undefined {
  let depth = 0;
  let i = start;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === LT && bytes[i + 1] === LT) {
      depth++;
      i += 2;
    } else if (b === GT && bytes[i + 1] === GT) {
      depth--;
      i += 2;
      if (depth === 0) return undefined;
    } else if (b === LT) {
      // 16 進文字列（§7.3.4.3）
      while (i < bytes.length && bytes[i] !== GT) i++;
      i++;
    } else if (b === LPAREN) {
      i = skipLiteralString(bytes, i);
    } else if (b === PERCENT) {
      i = skipWhite(bytes, i);
    } else if (b === SLASH) {
      const { name, next } = readName(bytes, i);
      i = next;
      if (depth === 1 && `/${name}` === SUB_FILTER) {
        const valueAt = skipWhite(bytes, i);
        if (bytes[valueAt] !== SLASH) return undefined;
        return readName(bytes, valueAt).name;
      }
    } else {
      i++;
    }
  }
  return undefined;
}

/** 配列 1 つの配置を判定する（SPEC-WRITER-COMMON-ERRORS-012） */
function placementOf(
  bytes: Uint8Array,
  ranges: readonly number[],
  subFilter: string | undefined,
): ByteRangePlacement {
  // 1. どれかの組がファイルの外を指す（§12.8.1、Table 255）
  for (let k = 0; k < ranges.length; k += 2) {
    if ((ranges[k] as number) + (ranges[k + 1] as number) > bytes.length) return 'doesNotFit';
  }
  // 2. 判定の対象の SubFilter で、組が 2 つ
  if (subFilter !== undefined && CHECKED_SUB_FILTERS.has(subFilter) && ranges.length === 4) {
    const [a0, a1, b0] = ranges as [number, number, number, number];
    // 🔴 b0 + b1 がファイルの長さと等しいことは求めない（§12.8.1 の複数の署名。
    //    後の署名や増分更新が後ろに続く）
    return bytes[a0 + a1] === LT && b0 >= 1 && bytes[b0 - 1] === GT ? 'fits' : 'doesNotFit';
  }
  // 3. それ以外
  return 'notChecked';
}

/** 入力のバイト列から `/ByteRange` の配列を拾い、1 つずつ配置を判定する */
export function scanByteRangeEntries(bytes: Uint8Array): ByteRangeEntry[] {
  const entries: ByteRangeEntry[] = [];
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let from = 0;
  for (;;) {
    const offset = buffer.indexOf(NEEDLE, from);
    if (offset < 0) break;
    from = offset + NEEDLE.length;
    // `/ByteRangeX` のような別の名前は数えない
    if (!isWhite(bytes[from]) && !isDelimiter(bytes[from])) continue;
    const ranges = readIntPairArray(bytes, from);
    if (ranges === undefined) continue;
    const dictStart = findDictStart(bytes, offset);
    const subFilter = dictStart < 0 ? undefined : readSubFilter(bytes, dictStart);
    entries.push({ offset, ranges, subFilter, placement: placementOf(bytes, ranges, subFilter) });
  }
  return entries;
}

/** 入力のバイト列の `/ByteRange` の配列を、配置で分けて数える（SPEC-WRITER-COMMON-ERRORS-011） */
export function countByteRanges(bytes: Uint8Array): ByteRangeCounts {
  let fits = 0;
  let doesNotFit = 0;
  let notChecked = 0;
  const entries = scanByteRangeEntries(bytes);
  for (const entry of entries) {
    if (entry.placement === 'fits') fits++;
    else if (entry.placement === 'doesNotFit') doesNotFit++;
    else notChecked++;
  }
  return { found: entries.length, fits, doesNotFit, notChecked };
}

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
