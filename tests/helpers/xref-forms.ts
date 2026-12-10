/**
 * 相互参照の形の違う検体を作る関数と、出力の形を読む関数 —— テスト専用。
 *
 * **なぜ手で組むか。** このサーバーが書くのは「相互参照テーブルだけ」か「相互参照ストリームと
 * オブジェクトストリーム」の 2 つの形で、最後の節がテーブルで圧縮オブジェクトを持つ形
 * （ハイブリッド参照。ISO 32000-2 §7.5.8.4）は書かない。pdf-lib も qpdf も書かない。
 * 検体が全部このサーバーの出力だったので、この形は 0.33.0 まで一度もテストを通らなかった
 * （#54。veraPDF-corpus の Isartor test suite manual.pdf で見つかった）。
 *
 * **出力の形は、バイト列から読む。** src は normativepdf で入力の形を読む。同じ実装で
 * 読み戻すと、読み方の誤りが書く側と読む側で打ち消し合う（GUARDS T-2）。ページ数と Info は、
 * テストの側で pdf-lib を使って読む。
 */

import { PDFDocument } from 'pdf-lib';

const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
const bytesOf = (text: string): Buffer => Buffer.from(text, 'latin1');
const pad10 = (n: number): string => String(n).padStart(10, '0');

/**
 * ハイブリッド参照の文書（§7.5.8.4 の EXAMPLE と同じ並び）。1 ページ。
 *
 * | 番号 | 中身 | 置き場 |
 * |---|---|---|
 * | 1 | 目録 | ファイルの最上位。主の相互参照テーブルが指す |
 * | 2 | オブジェクトストリーム（3・4・5 を持つ） | 相互参照ストリームが指す |
 * | 3 | ページツリー | オブジェクトストリームの中 |
 * | 4 | ページ | オブジェクトストリームの中 |
 * | 5 | Info（`/Title (before)`） | オブジェクトストリームの中 |
 * | 6 | 相互参照ストリーム（2〜6 の項目） | 最後の trailer の `/XRefStm` が指す |
 *
 * 主の相互参照テーブルは 2〜6 を free の項目にする。PDF 1.5 より前の読み手にはページが見えない。
 * 最後の節は、項目の無い更新のテーブルで、`/Prev` が主のテーブル、`/XRefStm` が 6 を指す。
 * ストリームは、中身を目で追えるようにフィルターをかけない。
 */
export function hybridReferencePdf(): Uint8Array {
  const parts: Buffer[] = [];
  let length = 0;
  const push = (text: string): number => {
    const start = length;
    const chunk = bytesOf(text);
    parts.push(chunk);
    length += chunk.length;
    return start;
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const catalogAt = push('1 0 obj\n<< /Type /Catalog /Pages 3 0 R >>\nendobj\n');

  // 主の相互参照テーブル。隠すオブジェクト（2〜6）は free の項目で、free のリストにつなぐ
  const mainXrefAt = push(
    [
      'xref',
      '0 7',
      '0000000002 65535 f ',
      `${pad10(catalogAt)} 00000 n `,
      '0000000003 65535 f ',
      '0000000004 65535 f ',
      '0000000005 65535 f ',
      '0000000006 65535 f ',
      '0000000000 65535 f ',
      'trailer',
      '<< /Size 7 /Root 1 0 R /Info 5 0 R >>',
      'startxref',
      '',
    ].join('\n'),
  );
  push(`${mainXrefAt}\n%%EOF\n`);

  // オブジェクトストリーム（§7.5.7）。「番号 位置」の組が N 個、その後ろにオブジェクトの値
  const values = [
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 200 200] /Resources << >> >>',
    '<< /Title (before) >>',
  ];
  const offsets: number[] = [];
  let body = '';
  for (const value of values) {
    offsets.push(body.length);
    body += `${value}\n`;
  }
  const index = `${offsets.map((offset, i) => `${i + 3} ${offset}`).join(' ')}\n`;
  const objStmData = index + body;
  const objStmAt = push(
    `2 0 obj\n<< /Type /ObjStm /N 3 /First ${index.length} /Length ${objStmData.length} >>\n` +
      `stream\n${objStmData}endstream\nendobj\n`,
  );

  // 相互参照ストリーム（§7.5.8）。/W [1 2 1]、/Index [2 5]。項目は 2・3・4・5・6
  const xrefStmAt = length;
  const entry = (type: number, field2: number, field3: number): string =>
    String.fromCharCode(type, (field2 >> 8) & 0xff, field2 & 0xff, field3);
  const xrefData =
    entry(1, objStmAt, 0) +
    entry(2, 2, 0) +
    entry(2, 2, 1) +
    entry(2, 2, 2) +
    entry(1, xrefStmAt, 0);
  push(
    '6 0 obj\n<< /Type /XRef /Size 7 /Index [2 5] /W [1 2 1] /Root 1 0 R /Info 5 0 R ' +
      `/Length ${xrefData.length} >>\nstream\n${xrefData}\nendstream\nendobj\n`,
  );

  // 更新の相互参照テーブル。項目は無い。Table 19 の /XRefStm を持つ
  const updateXrefAt = push(
    `xref\n0 0\ntrailer\n<< /Size 7 /Prev ${mainXrefAt} /XRefStm ${xrefStmAt} ` +
      '/Root 1 0 R /Info 5 0 R >>\n',
  );
  push(`startxref\n${updateXrefAt}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}

/** 相互参照ストリームとオブジェクトストリームの文書（pdf-lib の既定の保存）。1 ページ */
export async function xrefStreamPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  doc.setTitle('before');
  return doc.save();
}

/** 相互参照テーブルだけの文書。1 ページ */
export async function xrefTablePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  doc.setTitle('before');
  return doc.save({ useObjectStreams: false });
}

/**
 * 相互参照ストリームの文書の後ろに、相互参照テーブルの節を追記した文書。
 *
 * 追記する節は、新しいオブジェクトを 1 つだけ持ち、`/Prev` が相互参照ストリームを指す。
 * `/XRefStm` は持たない（ハイブリッド参照ではない）。最後の節がテーブルで、圧縮オブジェクトは
 * 前の節の相互参照ストリームが指す。
 */
export async function tableUpdateOverXrefStreamPdf(): Promise<Uint8Array> {
  const base = await xrefStreamPdf();
  const text = latin1(base);
  const prev = startxrefOf(base);
  const head = text.slice(prev, prev + 600);
  const size = Number(/\/Size (\d+)/.exec(head)?.[1]);
  const root = /\/Root (\d+ \d+ R)/.exec(head)?.[1];
  const info = /\/Info (\d+ \d+ R)/.exec(head)?.[1];
  if (!Number.isInteger(size) || root === undefined) {
    throw new Error('the base document has no cross-reference stream dictionary at startxref');
  }
  const objectAt = base.length + 1;
  const object = `${size} 0 obj\n(appended by a cross-reference table section)\nendobj\n`;
  const xrefAt = objectAt + object.length;
  const tail =
    `\n${object}xref\n${size} 1\n${pad10(objectAt)} 00000 n \n` +
    `trailer\n<< /Size ${size + 1} /Root ${root}${info ? ` /Info ${info}` : ''} /Prev ${prev} >>\n` +
    `startxref\n${xrefAt}\n%%EOF\n`;
  return new Uint8Array(Buffer.concat([Buffer.from(base), bytesOf(tail)]));
}

/** ファイルの最後の `startxref` が指す位置 */
export function startxrefOf(bytes: Uint8Array): number {
  const matches = [...latin1(bytes).matchAll(/startxref\s+(\d+)/g)];
  const last = matches.at(-1)?.[1];
  if (last === undefined) throw new Error('no startxref');
  return Number(last);
}

export interface XrefForm {
  /** ヘッダーの 1 行目（`%PDF-1.4` など） */
  readonly header: string;
  /** 最後の `startxref` が指す節の種類 */
  readonly lastSection: 'table' | 'stream';
  /** `/Type /XRef` のオブジェクトがあるか */
  readonly hasXrefStream: boolean;
  /** `/Type /ObjStm` のオブジェクトの数 */
  readonly objectStreams: number;
  /** `/XRefStm` の鍵があるか */
  readonly hasXRefStm: boolean;
}

/** 出力の相互参照の形を、バイト列から読む */
export function readXrefForm(bytes: Uint8Array): XrefForm {
  const text = latin1(bytes);
  const at = startxrefOf(bytes);
  return {
    header: text.slice(0, text.indexOf('\n')).trimEnd(),
    lastSection: text.startsWith('xref', at) ? 'table' : 'stream',
    hasXrefStream: /\/Type\s*\/XRef\b/.test(text),
    objectStreams: (text.match(/\/Type\s*\/ObjStm\b/g) ?? []).length,
    hasXRefStm: /\/XRefStm\b/.test(text),
  };
}
