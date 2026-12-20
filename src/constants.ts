/**
 * Constants
 * マジックナンバー・上限値を一元管理（根拠はコメントで明示）
 */

/**
 * 標準ページサイズ [width, height]（pt, 縦向き）
 * ISO 216 (A系) と US サイズ
 */
export const PAGE_SIZES = {
  A4: [595.28, 841.89],
  A3: [841.89, 1190.55],
  A5: [419.53, 595.28],
  LETTER: [612, 792],
  LEGAL: [612, 1008],
} as const;

export type PageSizeName = keyof typeof PAGE_SIZES;

/**
 * 入力バリデーションの上限値
 */
export const LIMITS = {
  /** フォントサイズの範囲（pt） */
  FONT_SIZE_MIN: 4,
  FONT_SIZE_MAX: 96,
  /** マージンの範囲（pt）。0 は全面利用、上限はページの暴走防止 */
  MARGIN_MIN: 0,
  MARGIN_MAX: 300,
  /** 1 回の生成で受け付ける本文テキストの最大長（文字）。DoS/巨大PDF防止 */
  TEXT_MAX_LENGTH: 500_000,
  /** 表の最大列数・行数。レイアウト破綻と巨大化の防止 */
  TABLE_MAX_COLS: 40,
  TABLE_MAX_ROWS: 5_000,
  /** merge の最大入力ファイル数。暴走防止 */
  MERGE_MAX_INPUTS: 50,
  /** split の最大分割数。暴走防止 */
  SPLIT_MAX_PARTS: 200,
  /** しおりの最大総数・最大ネスト深さ */
  BOOKMARK_MAX_TOTAL: 2_000,
  BOOKMARK_MAX_DEPTH: 8,
  /** 埋め込みファイルの最大サイズ（バイト）。PDF 全体がメモリに載るため上限を設ける */
  ATTACHMENT_MAX_BYTES: 100 * 1024 * 1024,
  /**
   * 設定が無いときの、入力の PDF の大きさの上限（MiB）。reader・verify と同じ値
   * （pdf-agent-stack#67。SPEC-WRITER-COMMON-ERRORS-009）。実際の上限は {@link maxInputPdfBytes}。
   *
   * 199 MiB の検体で、編集の最大の常駐メモリーは 512〜530 MiB だった（0.35.1 の上限の定数だけを
   * 書き替えて測定。2026-12-13）。0.35.x までは 100 MiB の定数で、変える手段が無かった。
   */
  INPUT_PDF_DEFAULT_MAX_MB: 200,
  /**
   * `FONT_REQUIRED`・`MISSING_GLYPH` の `detail.characters` に入れる字の最大数
   * （SPEC-WRITER-COMMON-ERRORS-007）。日本語の長文を標準フォントに渡すと原因の字は数千になり、
   * 全部を載せるとエラーの本文が数十 KB になる。`detail.count` は常に全体の数。
   */
  ERROR_DETAIL_MAX_CHARACTERS: 1_000,
  /**
   * フォームの引数の誤りの `detail.availableFields`・`detail.availableOptions` に入れる数の最大
   * （SPEC-WRITER-COMMON-ERRORS-008）。`detail.count` は常に全体の数。
   */
  ERROR_DETAIL_MAX_ITEMS: 1_000,
} as const;

/** 1 MiB（1,048,576 バイト）。大きさの上限の単位。 */
export const MIB = 1024 * 1024;

/** 入力の PDF の大きさの上限を決める環境変数（単位は MiB。SPEC-WRITER-COMMON-ERRORS-009。0.36.0） */
export const MAX_FILE_SIZE_ENV = 'PDF_WRITER_MAX_FILE_SIZE_MB';

/**
 * そのときの入力の PDF の大きさの上限（バイト）。呼ぶたびに環境変数を読む。
 * 設定が無いとき・正の数でない値のときは既定（200 MiB）。
 */
export function maxInputPdfBytes(): number {
  const raw = process.env[MAX_FILE_SIZE_ENV];
  const mb = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
  return Math.floor((Number.isFinite(mb) && mb > 0 ? mb : LIMITS.INPUT_PDF_DEFAULT_MAX_MB) * MIB);
}

/** `allowLargeFile: true` で編集できる入力の大きさの天井を決める環境変数（単位は MiB。SPEC-WRITER-COMMON-ERRORS-021） */
export const MAX_FILE_SIZE_CEILING_ENV = 'PDF_WRITER_MAX_FILE_SIZE_CEILING_MB';

/** 天井の既定（MiB）。pdf-agent-stack#74 で 2026-12-14 に 1 GiB と決めた */
export const DEFAULT_MAX_FILE_SIZE_CEILING_MB = 1024;

/**
 * そのときの天井（バイト）。呼ぶたびに環境変数を読む。設定が無いとき・正の数でない値のときは
 * 1,024 MiB。基準（`maxInputPdfBytes`）より小さい値のときは、基準を天井とする（021）。
 */
export function maxInputPdfCeilingBytes(): number {
  const raw = process.env[MAX_FILE_SIZE_CEILING_ENV];
  const mb = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
  const ceiling = Math.floor(
    (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_FILE_SIZE_CEILING_MB) * MIB,
  );
  return Math.max(maxInputPdfBytes(), ceiling);
}

/** stamp_page_numbers の配置 */
export const STAMP_POSITIONS = [
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'top-left',
  'top-center',
  'top-right',
] as const;

/** stamp_page_numbers の既定値 */
export const STAMP_DEFAULTS = {
  format: '{n}',
  position: 'bottom-center',
  margin: 24,
  fontSize: 9,
  color: '#666666',
  startAt: 1,
} as const;

/** add_watermark の既定値 */
export const WATERMARK_DEFAULTS = {
  fontSize: 60,
  color: '#808080',
  opacity: 0.15,
  angle: 45,
  behind: true,
} as const;

/** attach_file が受け付ける AFRelationship（PDF/A-3 §6.8） */
export const ATTACHMENT_RELATIONSHIPS = [
  'Source',
  'Data',
  'Alternative',
  'Supplement',
  'Unspecified',
] as const;

/** add_annotation が受け付ける注釈種別 */
export const ANNOTATION_TYPES = ['text', 'highlight', 'square'] as const;

/** text 注釈のアイコン名（ISO 32000-1 Table 172 の一般的な値） */
export const ANNOTATION_ICONS = [
  'Note',
  'Comment',
  'Key',
  'Help',
  'NewParagraph',
  'Paragraph',
  'Insert',
] as const;

/** rotate_pages が受け付ける回転角（時計回り・度） */
export const ROTATION_ANGLES = [90, 180, 270] as const;

/**
 * レンダラが入力テキストに無くても描画しうる文字。
 *
 * フォントのサブセットは「入力テキスト」を基に行うため、レンダラが後から足す文字は
 * サブセットに含まれず .notdef（豆腐）になる。実例: Markdown の `- item` は原文に
 * 中黒を含まないが、箇条書きレンダラが '•' を描画する（v0.3.0〜v0.4.0 の回帰）。
 * 番号リストの marker（`1. `）も同様に生成物。
 */
export const RENDERER_GENERATED_CHARS = '•0123456789. ';

/**
 * フォントファイルのマジックナンバー（先頭 4 bytes）
 * .ttc（TrueTypeCollection）は pdf-lib がサブセット化できないため検知して弾く
 */
export const FONT_MAGIC = {
  /** 'ttcf' — TrueType Collection */
  TTC: 'ttcf',
} as const;
