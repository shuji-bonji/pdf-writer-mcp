/**
 * ファイルを範囲ごとに読む読み口（SPEC-WRITER-INCREMENTAL-UPDATE-001・COMMON-ERRORS-017）。
 *
 * normativepdf は、ファイル全体の `Uint8Array` の代わりに読み口（`ByteSource`: `length`・
 * 同期の `read(start, end)`・`blockSize`）を受け取り、壊れていない文書では、ヘッダー・
 * ファイルの末尾・相互参照節・求めたオブジェクトの範囲だけを読む（ISO 32000-2 R-7.5.5-1）。
 * normativepdf は読んだ塊を保存しないので、保存はここで持つ（最近の 64 個 = 4 MiB。
 * pdf-reader-mcp・pdf-verify-mcp の同名のファイルと同じ）。
 *
 * 読み取りは同期（`fs.readSync`）。normativepdf のオブジェクトの解析が同期だから。
 *
 * **ファイルを開いたままにしない。** 保存していない塊を読むたびに開いて閉じる。
 * 編集のツールは 10 を超え、どれも途中で断る道を持つので、閉じ忘れの道を作らないため
 * （verify は 1 つのツールの中でだけ開くので、開いたままにしている）。
 *
 * 🔴 読んでいる途中でファイルが書き換わったら、`FILE_CHANGED` で止める。開いたときの
 *    大きさと更新時刻を記録し、保存していない塊を読む前に比べる。増分更新は入力の複製の
 *    後ろに追記分を足すので、開いたときと違うファイルの上に書くと、追記分のオフセットが
 *    合わない。normativepdf が読みの例外を受け止めることがあるので、最初の失敗を
 *    `failure` に残し、呼び出し側が {@link FileByteSource.assertUnchanged} で改めて投げる。
 */

import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { ByteSource } from 'normativepdf';
import { fileChangedError, type PdfWriterError } from '../errors.js';

/** 1 つの塊の大きさ（バイト）。 */
export const FILE_BLOCK_SIZE = 64 * 1024;
/** 保存しておく塊の数（64 KiB × 64 = 4 MiB）。 */
export const CACHED_BLOCKS = 64;

export class FileByteSource implements ByteSource {
  readonly blockSize = FILE_BLOCK_SIZE;
  /** 塊の番号 → 中身。Map の並び順を「最近使った順」に使う。 */
  readonly #blocks = new Map<number, Uint8Array>();
  /** 最初に見つけた書き換え。以後の読みはすべてこれを投げる。 */
  failure: PdfWriterError | null = null;
  /** ファイルから読んだ塊の数・バイト数と、1 回に読んだ最大の長さ（測定用）。 */
  readonly reading = { blocks: 0, bytes: 0, largestRead: 0 };

  constructor(
    readonly path: string,
    readonly length: number,
    readonly mtimeMs: number,
  ) {}

  read(start: number, end: number): Uint8Array {
    if (this.failure) throw this.failure;
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    if (e === s) return new Uint8Array(0);
    const size = this.blockSize;
    const first = Math.floor(s / size);
    const last = Math.floor((e - 1) / size);
    if (first === last) {
      return this.#block(first).subarray(s - first * size, e - first * size);
    }
    const out = new Uint8Array(e - s);
    for (let i = first; i <= last; i += 1) {
      const block = this.#block(i);
      const from = Math.max(s, i * size);
      const to = Math.min(e, (i + 1) * size);
      out.set(block.subarray(from - i * size, to - i * size), from - s);
    }
    return out;
  }

  /** 読んでいる途中で書き換わっていたら、その例外を投げる。 */
  assertUnchanged(): void {
    if (this.failure) throw this.failure;
  }

  /** 今のファイルの大きさと更新時刻を、開いたときと比べる（SPEC-WRITER-COMMON-ERRORS-017）。 */
  checkFile(): void {
    this.assertUnchanged();
    let changed: string | null;
    try {
      const stats = statSync(this.path);
      changed = describeChange(this.length, this.mtimeMs, stats.size, stats.mtimeMs);
    } catch (error) {
      changed = `the file could not be read again (${error instanceof Error ? error.message : String(error)})`;
    }
    if (changed) this.#fail(changed);
  }

  #block(index: number): Uint8Array {
    const hit = this.#blocks.get(index);
    if (hit) {
      // 最近使った塊を後ろへ
      this.#blocks.delete(index);
      this.#blocks.set(index, hit);
      return hit;
    }
    const start = index * this.blockSize;
    const want = Math.min(this.blockSize, this.length - start);
    const block = new Uint8Array(want);
    let got = 0;
    let fd: number;
    try {
      fd = openSync(this.path, 'r');
    } catch (error) {
      this.#fail(
        `the file could not be opened again (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    try {
      const stats = statSync(this.path);
      const changed = describeChange(this.length, this.mtimeMs, stats.size, stats.mtimeMs);
      if (changed) this.#fail(changed);
      while (got < want) {
        const n = readSync(fd, block, got, want - got, start + got);
        if (n === 0) break;
        got += n;
      }
    } finally {
      closeSync(fd);
    }
    if (got < want) this.#fail(`asked for ${want} bytes at offset ${start}, got ${got}`);
    this.reading.blocks += 1;
    this.reading.bytes += got;
    this.reading.largestRead = Math.max(this.reading.largestRead, want);
    this.#blocks.set(index, block);
    if (this.#blocks.size > CACHED_BLOCKS) {
      const oldest = this.#blocks.keys().next().value;
      if (oldest !== undefined) this.#blocks.delete(oldest);
    }
    return block;
  }

  #fail(cause: string): never {
    this.failure = fileChangedError(this.path, cause);
    throw this.failure;
  }
}

/** 開いたときと今の大きさ・更新時刻を比べ、違えば何が変わったかを返す。 */
export function describeChange(
  size: number,
  mtimeMs: number,
  nowSize: number,
  nowMtimeMs: number,
): string | null {
  if (nowSize !== size) return `size changed from ${size} to ${nowSize} bytes`;
  if (nowMtimeMs !== mtimeMs) {
    return `modification time changed from ${new Date(mtimeMs).toISOString()} to ${new Date(nowMtimeMs).toISOString()}`;
  }
  return null;
}

/** ファイルの大きさと更新時刻を記録して読み口を返す。 */
export async function openFileByteSource(filePath: string): Promise<FileByteSource> {
  const stats = await stat(filePath);
  return new FileByteSource(filePath, stats.size, stats.mtimeMs);
}
