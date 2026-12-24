/**
 * 暗号化された検体を作る（変更 encrypted-incremental-update。#95）。
 *
 * `V` 5・`R` 6・`AESV3` の検体は normativepdf の `encryptPdf` で作る。利用者パスワードは空、
 * `P` は引数で選ぶ。`V` 4・`AESV2` の検体は、`encryptPdf` が書かない方式なので、
 * ISO 32000-2 §7.6.4.3.2（Algorithm 2）と §7.6.4.4.4（Algorithm 5）を手で計算して組む。
 * 文字列もストリームも持たない文書なので、暗号化するデータは無い。
 */

import { createHash } from 'node:crypto';
import { type CosObject, encryptPdf, PdfDocumentEditor } from 'normativepdf';

const name = (value: string): CosObject => ({ kind: 'name', value });
const int = (value: number): CosObject => ({ kind: 'integer', value });
const ref = (objectNumber: number): CosObject => ({
  kind: 'ref',
  objectNumber,
  generationNumber: 0,
});
const arr = (items: CosObject[]): CosObject => ({ kind: 'array', items });
const dict = (entries: Record<string, CosObject>): CosObject => ({
  kind: 'dict',
  entries: new Map(Object.entries(entries)),
});

/** 固定の列を返す乱数（検体を毎回同じバイト列にする） */
export function seededRandom(start: number): (length: number) => Uint8Array {
  let seed = start;
  return (length) =>
    Uint8Array.from({ length }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed & 0xff;
    });
}

export interface EncryptedSpecimenOptions {
  /** 暗号化辞書の `P`。既定は -4（すべて許す） */
  readonly p?: number;
  /** 利用者パスワード。既定は空 */
  readonly userPassword?: string;
  /** 構造木の根と `/MarkInfo /Marked true` を持たせる */
  readonly tagged?: boolean;
}

/** 1 ページの文書を `V` 5・`R` 6・`AESV3` で暗号化する（相互参照は表） */
export function encryptedSpecimen(options: EncryptedSpecimenOptions = {}): Uint8Array {
  const catalog: Record<string, CosObject> = { Type: name('Catalog'), Pages: ref(2) };
  const objects: CosObject[] = [
    dict(catalog),
    dict({ Type: name('Pages'), Kids: arr([ref(3)]), Count: int(1) }),
    dict({
      Type: name('Page'),
      Parent: ref(2),
      Resources: dict({}),
      MediaBox: arr([int(0), int(0), int(612), int(792)]),
    }),
  ];
  if (options.tagged) {
    catalog.MarkInfo = dict({ Marked: { kind: 'boolean', value: true } });
    catalog.StructTreeRoot = ref(4);
    objects[0] = dict(catalog);
    objects.push(dict({ Type: name('StructTreeRoot') }));
  }
  return encryptPdf(
    objects.map((object, i) => ({ objectNumber: i + 1, generationNumber: 0, object })) as never,
    dict({ Size: int(objects.length + 1), Root: ref(1) }) as never,
    {
      method: 'AESV3',
      userPassword: new TextEncoder().encode(options.userPassword ?? ''),
      ownerPassword: new TextEncoder().encode('owner'),
      permissions: { p: options.p ?? -4 },
      random: seededRandom(7),
    },
  );
}

/**
 * 暗号化された文書に、相互参照ストリームの増分更新を 1 つ足す。
 * 最も新しい相互参照の節が相互参照ストリームになる。
 */
export async function withXrefStreamUpdate(bytes: Uint8Array): Promise<Uint8Array> {
  const editor = await PdfDocumentEditor.open(bytes);
  const [page] = await editor.pages();
  if (!page?.ref) throw new Error('withXrefStreamUpdate: the first page has no reference');
  const entries = new Map(page.dict.entries);
  entries.set('Rotate', int(0));
  editor.set(page.ref.objectNumber, { kind: 'dict', entries }, page.ref.generationNumber);
  const { bytes: out } = await editor.appendUpdate({ xref: 'stream', random: seededRandom(5) });
  return out;
}

/** `Perms` を変えずに、暗号化辞書の `P` だけを書き換える（-4 → -8。長さは同じ） */
export function withMismatchedP(bytes: Uint8Array): Uint8Array {
  const out = Buffer.from(bytes);
  const at = out.indexOf('/P -4', 0, 'latin1');
  if (at < 0) throw new Error('withMismatchedP: "/P -4" not found');
  out.write('/P -8', at, 'latin1');
  return new Uint8Array(out);
}

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + (s[i] as number) + (key[i % key.length] as number)) & 0xff;
    [s[i], s[j]] = [s[j] as number, s[i] as number];
  }
  const out = new Uint8Array(data.length);
  let a = 0;
  let b = 0;
  for (let k = 0; k < data.length; k++) {
    a = (a + 1) & 0xff;
    b = (b + (s[a] as number)) & 0xff;
    [s[a], s[b]] = [s[b] as number, s[a] as number];
    out[k] = (data[k] as number) ^ (s[((s[a] as number) + (s[b] as number)) & 0xff] as number);
  }
  return out;
}

const md5 = (...parts: Uint8Array[]): Buffer => {
  const hash = createHash('md5');
  for (const part of parts) hash.update(part);
  return hash.digest();
};

/** 1 ページの文書を `V` 4・`R` 4・`AESV2`（利用者パスワードは空、`P` -4）で組む */
export function aesV2Specimen(): Uint8Array {
  const id = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const o = Buffer.alloc(32, 0x5a);
  const p = Buffer.alloc(4);
  p.writeInt32LE(-4);
  // Algorithm 2: 空のパスワードは詰め物の 32 バイトそのもの
  let key = md5(PAD, o, p, id);
  for (let i = 0; i < 50; i++) key = md5(key.subarray(0, 16));
  // Algorithm 5
  let u = rc4(key, md5(PAD, id));
  for (let i = 1; i <= 19; i++)
    u = rc4(
      Uint8Array.from(key, (b) => b ^ i),
      u,
    );
  const uEntry = Buffer.concat([Buffer.from(u), Buffer.alloc(16)]);

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 612 792] >>\nendobj\n',
    `4 0 obj\n<< /Filter /Standard /V 4 /R 4 /Length 128 /CF << /StdCF << /CFM /AESV2 /AuthEvent /DocOpen /Length 16 >> >> /StmF /StdCF /StrF /StdCF /O <${o.toString('hex')}> /U <${uEntry.toString('hex')}> /P -4 >>\nendobj\n`,
  ];
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xref = body.length;
  body += `xref\n0 5\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  const hex = id.toString('hex');
  body += `trailer\n<< /Size 5 /Root 1 0 R /Encrypt 4 0 R /ID [<${hex}> <${hex}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, 'latin1'));
}
