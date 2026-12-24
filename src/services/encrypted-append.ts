/**
 * 暗号化された文書への増分更新の入口（SPEC-WRITER-INCREMENTAL-UPDATE-006・007、
 * SPEC-WRITER-COMMON-ERRORS-022〜025。#95）。
 *
 * 🔴 **`P` を守るのは writer の方針である。** ISO 32000-2 §7.6.4.1 が「ファイルの許可に従って
 *    利用者アクセスを制限する」と求める相手は PDF reader で、書く側を名指しした文は無い
 *    （2026-12-25 に pdf-spec-mcp 0.15.0 で確かめた）。writer は空の利用者パスワードで開く
 *    ので、利用者アクセスの制限を同じように守る。
 * 🔴 **ビットの対応のうち、明文があるのは `add_bookmarks` のビット 11 と `add_annotation` の
 *    ビット 6 だけ**（§7.6.4.2 Table 22）。ほかは「ビット 6・9・11 が扱うもの以外の内容の変更」
 *    としてビット 4 に置いた解釈で、迷うものは厳しい側（ビット 4 も求める）にしてある。
 */

import type { EncryptionInfo, PdfDocument, RandomBytes } from 'normativepdf';
import type { EncryptionDetail } from '../errors.js';

/** ツールが要る `P` のビット（Table 22 の番号。最下位が 1） */
export interface EncryptedAppendPolicy {
  /** どの文書でも要るビット */
  readonly bits: readonly number[];
  /** タグ付きの文書（構造木も書き換える）で、追加で要るビット */
  readonly taggedBits?: readonly number[];
}

/** 暗号化した増分を書けるツールと、要るビット（SPEC-WRITER-COMMON-ERRORS-024） */
export const ENCRYPTED_APPEND = {
  add_bookmarks: { bits: [11] },
  add_annotation: { bits: [6], taggedBits: [4] },
  tag_form_fields: { bits: [6, 4] },
  set_metadata: { bits: [4] },
  attach_file: { bits: [4] },
  ensure_tagged: { bits: [4] },
  stamp_page_numbers: { bits: [4] },
  add_watermark: { bits: [4] },
} as const satisfies Record<string, EncryptedAppendPolicy>;

/** 暗号化した増分を書けるツールの名前（エラーの文に使う） */
export const ENCRYPTED_APPEND_TOOLS = Object.keys(ENCRYPTED_APPEND) as readonly string[];

/**
 * 初期化ベクトルの乱数（SPEC-WRITER-INCREMENTAL-UPDATE-007。§7.6.3.3）。
 * 🔴 `SOURCE_DATE_EPOCH` から作らない。同じ鍵で同じ IV を使うと、同じ平文が同じ暗号文になる
 */
export const cryptoRandom: RandomBytes = (length) =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

/** `P` で 0 になっている、要るビット（昇順） */
export function missingPermissionBits(p: number, required: readonly number[]): number[] {
  return required.filter((bit) => ((p >> (bit - 1)) & 1) === 0).sort((a, b) => a - b);
}

/** その文書でツールが要るビット（昇順・重複なし） */
export function requiredPermissionBits(policy: EncryptedAppendPolicy, tagged: boolean): number[] {
  const bits = new Set<number>(policy.bits);
  if (tagged) for (const bit of policy.taggedBits ?? []) bits.add(bit);
  return [...bits].sort((a, b) => a - b);
}

/**
 * 鍵を導けた暗号化文書が、増分で書ける文書かを調べる（SPEC-WRITER-COMMON-ERRORS-023）。
 *
 * 方式（`Standard`・`V` 5・`R` 6・`AESV3`・`EFF`）は normativepdf の `updateEncryptor` に
 * 判定させる —— 対象の条件を 2 か所に書かない。
 */
export function describeEncryption(base: PdfDocument): EncryptionDetail {
  const info = base.encryption as EncryptionInfo | undefined;
  if (info === undefined) {
    return { keyDerived: false, appendable: false, reason: 'KEY_NOT_DERIVED' };
  }
  const facts = { keyDerived: true, v: info.v, r: info.revision, p: info.p };
  try {
    base.updateEncryptor(cryptoRandom);
  } catch {
    return { ...facts, appendable: false, reason: 'UNSUPPORTED_ENCRYPTION' };
  }
  // `Perms` と `P` が合わない文書は、どちらの値を信じるかを writer が決めない（§7.6.4.4 に
  // 合わないときの扱いは無い）
  if (info.permsConsistent !== true) {
    return { ...facts, appendable: false, reason: 'PERMS_MISMATCH' };
  }
  // 回復読みは文書を組み直すので、鍵を持つ文書の口を使えない
  if (base.chainStop.kind !== 'complete') {
    return { ...facts, appendable: false, reason: 'BROKEN_CHAIN' };
  }
  return { ...facts, appendable: true };
}
