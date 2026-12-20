/**
 * /ByteRange の配置の判定（openspec/changes/byte-range-fit。#45）
 *
 * 0.36.x は `/ByteRange` という語がファイルにあるかだけを見ていたので、全体を書き直されて
 * 署名の範囲がもう残っていないファイルにも `preserveSignatures` を案内し、増分更新を足して
 * 成功を返していた。ここでは、配列を読み、`/SubFilter` ごとに `<` と `>` の位置で
 * 3 つに分けることを確かめる。
 *
 * 🔴 検体は手で組む。仕様の Scenario が名指す検体（`selfmade-pades-lta.pdf` など）は
 *    このリポジトリに無いので、同じ形を作る:
 *    - 署名したまま: `/ByteRange` が `/Contents` の `<` と `>` の前後を指すファイル
 *    - 全体を書き直した: 同じ署名辞書のまま、前にバイトを足して位置をずらしたファイル
 *      （`qpdf in.pdf out.pdf` の書き直しと同じく、配列の値は元のファイルのもの）
 *    署名の値（`/Contents`）は 0 で埋める。ダイジェストは計算しない仕様なので、値は見ない。
 */

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { encryptPdf } from 'normativepdf';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import {
  appendedWarnings,
  countByteRanges,
  rewrittenWarnings,
} from '../src/services/signature-scan.js';
import { asPublic } from './helpers/public-args.js';

// biome-ignore lint/suspicious/noExplicitAny: 応答の形そのものを検査する
type Body = any;

let client: Client;
let dir: string;

async function call(
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; body: Body }> {
  const result = (await client.callTool({ name: toolName, arguments: asPublic(args) })) as {
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
  };
  const text = result.content.find((c) => c.type === 'text')?.text ?? '';
  return { isError: result.isError === true, body: JSON.parse(text) };
}

const PLACEHOLDER = '[0000000000 0000000000 0000000000 0000000000]';
const CONTENTS = `<${'0'.repeat(64)}>`;

function formatRanges(ranges: readonly number[]): string {
  return `[${ranges.map((v) => String(v).padStart(10, '0')).join(' ')}]`;
}

/** 古典 xref の文書を組む。`padding` はヘッダーの直後に足すコメントのバイト数 */
function assemble(objects: string[], padding = 0): Buffer {
  let body = '%PDF-1.7\n';
  if (padding > 0) body += `%${'x'.repeat(padding - 2)}\n`;
  const offsets: number[] = [];
  for (const [index, o] of objects.entries()) {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${o}\nendobj\n`;
  }
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

function signedObjects(subFilter: string, byteRange: string): string[] {
  return [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [4 0 R] >>',
    '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /Rect [0 0 0 0] /F 132 /P 3 0 R /V 5 0 R >>',
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /${subFilter} /ByteRange ${byteRange} /Contents ${CONTENTS} /Name (Signer <<x>>) /M (D:20261218000000Z) >>`,
  ];
}

/** `/Contents` の `<` と `>` の前後を指す配列（このファイルの上で合う配列） */
function rangesAround(bytes: Buffer, sigOffset: number): number[] {
  const lt = bytes.indexOf('/Contents <', sigOffset, 'latin1') + '/Contents '.length;
  const gt = bytes.indexOf('>', lt, 'latin1') + 1;
  return [0, lt, gt, bytes.length - gt];
}

/** 署名したままのファイル。`padding` を足すと、配列の値はそのままに位置だけずれる */
function signedPdf(subFilter: string, padding = 0): Buffer {
  const draft = assemble(signedObjects(subFilter, PLACEHOLDER));
  const ranges = rangesAround(draft, draft.indexOf('/Type /Sig', 0, 'latin1'));
  return assemble(signedObjects(subFilter, formatRanges(ranges)), padding);
}

/**
 * 増分更新で署名を 1 つ足す（配列はこの更新の後のファイルの上で合う）。
 *
 * `withField` が真（既定）なら、署名フィールド（obj 7）も足して catalog の `/Fields` に載せる。
 * 偽なら署名辞書だけを足し、どのフィールドからも辿れない署名辞書（孤立した署名辞書）を作る。
 * 0.39.0 はこの検体を数えず、0.40.0 から verify と同じく数える（SPEC-WRITER-COMMON-ERRORS-018）。
 */
function appendSignature(base: Buffer, subFilter: string, withField = true): Buffer {
  const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(base.toString('latin1'))?.[1]);
  const build = (byteRange: string) => {
    let text = '';
    const sigOffset = base.length + text.length;
    text += `6 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /${subFilter} /ByteRange ${byteRange} /Contents ${CONTENTS} >>\nendobj\n`;
    let entries = `6 1\n${String(sigOffset).padStart(10, '0')} 00000 n \n`;
    let head = '0 1\n0000000000 65535 f \n';
    let size = 7;
    if (withField) {
      const fieldOffset = base.length + text.length;
      text += '7 0 obj\n<< /FT /Sig /T (Signature2) /V 6 0 R >>\nendobj\n';
      const catalogOffset = base.length + text.length;
      text +=
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 7 0 R] /SigFlags 3 >> >>\nendobj\n';
      head = `0 2\n0000000000 65535 f \n${String(catalogOffset).padStart(10, '0')} 00000 n \n`;
      entries = `6 2\n${String(sigOffset).padStart(10, '0')} 00000 n \n${String(fieldOffset).padStart(10, '0')} 00000 n \n`;
      size = 8;
    }
    const xref = base.length + text.length;
    text += `xref\n${head}${entries}`;
    text += `trailer\n<< /Size ${size} /Root 1 0 R /Prev ${prev} >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.concat([base, Buffer.from(text, 'latin1')]);
  };
  const draft = build(PLACEHOLDER);
  return build(formatRanges(rangesAround(draft, base.length)));
}

/** `FT` を親だけが持ち、`V` を子が持つ署名フィールド（Table 226 の継承） */
function inheritedFtPdf(): Buffer {
  const objects = (byteRange: string) => [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [6 0 R] >>',
    '<< /FT /Sig /T (Parent) /Kids [6 0 R] >>',
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange ${byteRange} /Contents ${CONTENTS} >>`,
    '<< /Type /Annot /Subtype /Widget /T (Kid) /Parent 4 0 R /Rect [0 0 0 0] /F 132 /P 3 0 R /V 5 0 R >>',
  ];
  const draft = assemble(objects(PLACEHOLDER));
  const ranges = rangesAround(draft, draft.indexOf('/Type /Sig', 0, 'latin1'));
  return assemble(objects(formatRanges(ranges)));
}

/**
 * catalog に `/AcroForm` が無く、ページの `/Annots` に署名フィールドがある文書
 * （veraPDF コーパスの `6-1-12-t01-pass-a.pdf` と同じ形）
 */
function noAcroFormPdf(): Buffer {
  const objects = (byteRange: string) => [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R] >>',
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange ${byteRange} /Contents ${CONTENTS} >>`,
    '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature2) /Rect [0 0 0 0] /F 132 /P 3 0 R /V 4 0 R >>',
  ];
  const draft = assemble(objects(PLACEHOLDER));
  const ranges = rangesAround(draft, draft.indexOf('/Type /Sig', 0, 'latin1'));
  return assemble(objects(formatRanges(ranges)));
}

/** 署名辞書を持たず、`%%EOF` の後ろに `% /ByteRange [0 0 0 0]` のコメントの行を持つ文書 */
function commentOnlyPdf(): Buffer {
  const base = assemble([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> >>',
  ]);
  return Buffer.concat([base, Buffer.from('% /ByteRange [0 0 0 0]\n', 'latin1')]);
}

/** 内容ストリームの文字列に `/ByteRange` の語だけを持つファイル */
function wordOnlyPdf(): Buffer {
  const content = 'BT (/ByteRange) Tj ET';
  return assemble([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]);
}

/** 空の利用者パスワードで暗号化した、署名辞書を 1 つ持つ文書 */
function encryptedSignedPdf(): Uint8Array {
  const name = (value: string) => ({ kind: 'name', value });
  const int = (value: number) => ({ kind: 'integer', value });
  const ref = (objectNumber: number) => ({ kind: 'ref', objectNumber, generationNumber: 0 });
  const arr = (items: unknown[]) => ({ kind: 'array', items });
  const dict = (entries: Record<string, unknown>) => ({
    kind: 'dict',
    entries: new Map(Object.entries(entries)),
  });
  const objects = [
    dict({ Type: name('Catalog'), Pages: ref(2) }),
    dict({ Type: name('Pages'), Kids: arr([ref(3)]), Count: int(1) }),
    dict({
      Type: name('Page'),
      Parent: ref(2),
      Resources: dict({}),
      MediaBox: arr([int(0), int(0), int(200), int(200)]),
    }),
    dict({
      Type: name('Sig'),
      Filter: name('Adobe.PPKLite'),
      SubFilter: name('ETSI.CAdES.detached'),
      ByteRange: arr([int(0), int(10), int(20), int(30)]),
      Contents: { kind: 'string', bytes: new Uint8Array(32), form: 'hex' },
    }),
  ].map((object, i) => ({ objectNumber: i + 1, generationNumber: 0, object }));
  let seed = 11;
  const random = (length: number) =>
    Uint8Array.from({ length }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed & 0xff;
    });
  return encryptPdf(objects as never, dict({ Size: int(5), Root: ref(1) }) as never, {
    method: 'AESV3',
    userPassword: new Uint8Array(0),
    ownerPassword: new TextEncoder().encode('owner'),
    random,
  });
}

const files = {
  signed: '',
  signedTwice: '',
  rewritten: '',
  rewrittenPlusOne: '',
  outside: '',
  x509: '',
  wordOnly: '',
  encSigned: '',
  orphanPlusField: '',
  inheritedFt: '',
  noAcroForm: '',
  commentOnly: '',
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'writer-byte-range-'));
  const put = (n: string, bytes: Uint8Array) => {
    const p = join(dir, n);
    writeFileSync(p, bytes);
    return p;
  };
  const signed = signedPdf('ETSI.CAdES.detached');
  files.signed = put('signed.pdf', signed);
  files.signedTwice = put(
    'signed-twice.pdf',
    appendSignature(signedPdf('adbe.pkcs7.detached'), 'ETSI.RFC3161'),
  );
  const rewritten = signedPdf('ETSI.CAdES.detached', 37);
  files.rewritten = put('rewritten.pdf', rewritten);
  files.rewrittenPlusOne = put(
    'rewritten-plus-one.pdf',
    appendSignature(rewritten, 'adbe.pkcs7.detached'),
  );
  files.outside = put(
    'outside.pdf',
    assemble(signedObjects('adbe.pkcs7.detached', '[0 1022 4862 6654]')),
  );
  files.x509 = put('x509.pdf', signedPdf('adbe.x509.rsa_sha1'));
  files.wordOnly = put('word-only.pdf', wordOnlyPdf());
  files.encSigned = put('enc-signed.pdf', encryptedSignedPdf());
  files.orphanPlusField = put(
    'orphan-plus-field.pdf',
    appendSignature(signedPdf('ETSI.CAdES.detached'), 'adbe.pkcs7.detached', false),
  );
  files.inheritedFt = put('inherited-ft.pdf', inheritedFtPdf());
  files.noAcroForm = put('no-acroform.pdf', noAcroFormPdf());
  files.commentOnly = put('comment-only.pdf', commentOnlyPdf());

  const server = buildServer();
  client = new Client({ name: 'byte-range-fit-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

const read = (path: string) => countByteRanges(readFileSync(path));
const actionsOf = (body: Body): string[] =>
  (body.next_actions ?? []).map((a: { action: string }) => a.action);

describe('SPEC-WRITER-COMMON-ERRORS-005 暗号化文書の拒否は、鍵を導けたかを分けて返す', () => {
  it('SPEC-WRITER-COMMON-ERRORS-005 署名辞書を持つ暗号化文書は、復号の例を出さずに署名辞書があることを書く', async () => {
    const { isError, body } = await call('set_metadata', {
      inputPath: files.encSigned,
      outputPath: join(dir, 'never-enc.pdf'),
      title: 'x',
    });
    expect(isError).toBe(true);
    expect(body.code).toBe('ENCRYPTED_PDF');
    expect(body.detail?.keyDerived).toBe(true);
    expect(body.detail?.byteRanges?.found).toBe(1);
    expect(body.hint).toMatch(/\/ByteRange/);
    expect(body.hint).toMatch(/pdf-reader-mcp/);
    expect(body.hint).not.toMatch(/qpdf/);
    expect(body.hint).not.toMatch(/--decrypt/);
    expect(actionsOf(body)).not.toContain('retry_with_preserveSignatures');
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-018 署名辞書は相互参照の間接オブジェクトから、verify と同じ規則で数える', () => {
  it('SPEC-WRITER-COMMON-ERRORS-018 配列として読めない /ByteRange の文字列は数えない', async () => {
    expect(read(files.wordOnly).found).toBe(0);
    // 署名の無い文書として扱う（SPEC-WRITER-COMMON-ERRORS-013）
    const { isError } = await call('set_metadata', {
      inputPath: files.wordOnly,
      outputPath: join(dir, 'word-only-out.pdf'),
      title: 'x',
    });
    expect(isError).toBe(false);
  });

  /** フラグ無しの set_metadata が返す SIGNED_PDF の数（入口の数え方そのもの） */
  const entryCounts = async (inputPath: string, name: string) => {
    const { isError, body } = await call('set_metadata', {
      inputPath,
      outputPath: join(dir, name),
      title: 'x',
    });
    return { isError, body, counts: body.detail?.byteRanges };
  };

  it('SPEC-WRITER-COMMON-ERRORS-018 署名フィールドの V にある署名辞書を数える', async () => {
    const { body, counts } = await entryCounts(files.signed, 'never-011-a.pdf');
    expect(body.code).toBe('SIGNED_PDF');
    expect(counts).toEqual({ found: 1, fits: 1, doesNotFit: 0, notChecked: 0 });
  });

  it('SPEC-WRITER-COMMON-ERRORS-018 親から継承した FT も署名フィールドとして辿る', async () => {
    const { body, counts } = await entryCounts(files.inheritedFt, 'never-011-b.pdf');
    expect(body.code).toBe('SIGNED_PDF');
    expect(counts?.found).toBe(1);
  });

  it('SPEC-WRITER-COMMON-ERRORS-018 どのフィールドからも辿れない署名辞書も数える', async () => {
    // 0.39.0（/AcroForm の /Fields から辿る数え方）では 1
    const { body, counts } = await entryCounts(files.orphanPlusField, 'never-018-c.pdf');
    expect(body.code).toBe('SIGNED_PDF');
    expect(counts?.found).toBe(2);
  });

  it('SPEC-WRITER-COMMON-ERRORS-018 /AcroForm の無い文書のページ上の署名フィールドを数える', async () => {
    // 0.39.0 では 0（SIGNED_PDF にならずに全体を書き直していた）
    const { body, counts } = await entryCounts(files.noAcroForm, 'never-018-e.pdf');
    expect(body.code).toBe('SIGNED_PDF');
    expect(counts).toEqual({ found: 1, fits: 1, doesNotFit: 0, notChecked: 0 });
  });

  it('SPEC-WRITER-COMMON-ERRORS-018 コメントの中の /ByteRange は数えない', async () => {
    // バイト列の走査（0.38.0 の数え方）では 1
    expect(read(files.commentOnly).found).toBe(1);
    const { isError } = await entryCounts(files.commentOnly, 'comment-only-out.pdf');
    expect(isError).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-018 暗号化された文書はフィールドを辿らずに数える', async () => {
    // encryptedSignedPdf の署名辞書は、どのフィールドからも参照されない
    const { body } = await call('set_metadata', {
      inputPath: files.encSigned,
      outputPath: join(dir, 'never-011-d.pdf'),
      title: 'x',
    });
    expect(body.code).toBe('ENCRYPTED_PDF');
    expect(body.detail?.byteRanges?.found).toBe(1);
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-012 配列の配置は、SubFilter ごとの条文で 3 つに分ける', () => {
  it('SPEC-WRITER-COMMON-ERRORS-012 全体を書き直したファイルの配列は doesNotFit', () => {
    const counts = read(files.rewritten);
    expect(counts.found).toBeGreaterThanOrEqual(1);
    expect(counts.doesNotFit).toBe(counts.found);
  });

  it('SPEC-WRITER-COMMON-ERRORS-012 範囲がファイルの外を指す配列は doesNotFit', () => {
    const counts = read(files.outside);
    expect(counts.found).toBe(1);
    expect(counts.doesNotFit).toBe(1);
  });

  it('SPEC-WRITER-COMMON-ERRORS-012 署名したままのファイルの配列は fits', () => {
    for (const path of [files.signed, files.signedTwice]) {
      const counts = read(path);
      expect(counts.found).toBeGreaterThanOrEqual(1);
      expect(counts.doesNotFit).toBe(0);
      expect(counts.notChecked).toBe(0);
      expect(counts.fits).toBe(counts.found);
    }
    expect(read(files.signedTwice).found).toBe(2);
  });

  it('SPEC-WRITER-COMMON-ERRORS-012 adbe.x509.rsa_sha1 は範囲の中なら notChecked', () => {
    const counts = read(files.x509);
    expect(counts).toEqual({ found: 1, fits: 0, doesNotFit: 0, notChecked: 1 });
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-013 SIGNED_PDF は配置の数を書き、合う配列があるときだけ preserveSignatures を案内する', () => {
  it('SPEC-WRITER-COMMON-ERRORS-013 フラグが無ければ SIGNED_PDF で断り、配置の数を書く', async () => {
    const { body } = await call('set_metadata', {
      inputPath: files.rewrittenPlusOne,
      outputPath: join(dir, 'never-013.pdf'),
      title: 'x',
    });
    expect(body.code).toBe('SIGNED_PDF');
    expect(body.detail?.byteRanges).toEqual({ found: 2, fits: 1, doesNotFit: 1, notChecked: 0 });
    expect(actionsOf(body)).toEqual([
      'retry_with_preserveSignatures',
      'retry_with_allowBreakingSignatures',
    ]);
  });

  it('SPEC-WRITER-COMMON-ERRORS-013 一部の配列が合わないファイルへの preserveSignatures は通して件数を書く', async () => {
    const { isError, body } = await call('set_metadata', {
      inputPath: files.rewrittenPlusOne,
      outputPath: join(dir, 'plus-one-out.pdf'),
      title: 'x',
      preserveSignatures: true,
    });
    expect(isError).toBe(false);
    expect(body.incremental).toBe(true);
    const about = (body.warnings ?? []).filter((w: string) => w.includes('/ByteRange'));
    expect(about.join('\n')).toMatch(/\b1 of the 2\b/);
  });

  it('SPEC-WRITER-COMMON-ERRORS-013 すべての配列が合うファイルは今までどおり', async () => {
    const { isError, body } = await call('set_metadata', {
      inputPath: files.signed,
      outputPath: join(dir, 'signed-out.pdf'),
      title: 'x',
      preserveSignatures: true,
    });
    expect(isError).toBe(false);
    expect(body.incremental).toBe(true);
    expect((body.warnings ?? []).filter((w: string) => w.includes('/ByteRange'))).toEqual([]);
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-014 allowBreakingSignatures の成功は、署名辞書が出力に残ることを書く', () => {
  it('SPEC-WRITER-COMMON-ERRORS-014 allowBreakingSignatures の成功は署名辞書が残ることを書く', async () => {
    const { isError, body } = await call('set_metadata', {
      inputPath: files.signed,
      outputPath: join(dir, 'broken-out.pdf'),
      title: 'x',
      allowBreakingSignatures: true,
    });
    expect(isError).toBe(false);
    expect((body.warnings ?? []).join('\n')).toMatch(/signature dictionar(y|ies)[^.]*remain/i);
  });

  it('SPEC-WRITER-COMMON-ERRORS-014 ページを複製する編集も、出力に残った署名辞書を書く', async () => {
    const { isError, body } = await call('extract_pages', {
      inputPath: files.signed,
      outputPath: join(dir, 'extract-out.pdf'),
      pages: '1',
      allowBreakingSignatures: true,
    });
    expect(isError).toBe(false);
    expect((body.warnings ?? []).join('\n')).toMatch(/signature dictionar(y|ies)[^.]*remain/i);
  });
});

/** 署名が有効であることを言う語（SPEC-WRITER-COMMON-ERRORS-015） */
const VALIDITY = /\bvalid\b|intact|authentic|keep(ing)? the signatures/i;

describe('SPEC-WRITER-COMMON-ERRORS-015 応答と説明文は、署名が有効であることを言わない', () => {
  it('SPEC-WRITER-COMMON-ERRORS-015 署名についての文に有効性の語が無い', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.description ?? '', tool.name).not.toMatch(VALIDITY);
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toMatch(VALIDITY);
    }
    expect(client.getInstructions() ?? '').not.toMatch(VALIDITY);

    const refused = await call('set_metadata', {
      inputPath: files.signed,
      outputPath: join(dir, 'never-015.pdf'),
      title: 'x',
    });
    expect(refused.body.code).toBe('SIGNED_PDF');
    expect(JSON.stringify(refused.body)).not.toMatch(VALIDITY);

    for (const path of [files.signed, files.rewrittenPlusOne, files.x509]) {
      const kept = await call('set_metadata', {
        inputPath: path,
        outputPath: join(dir, 'kept-015.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(kept.isError).toBe(false);
      const { base64: _omit, ...rest } = kept.body;
      expect(JSON.stringify(rest)).not.toMatch(VALIDITY);
    }
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-016 どの配列も合わない文書への preserveSignatures は断る', () => {
  it('SPEC-WRITER-COMMON-ERRORS-016 どの配列も合わないファイルへの preserveSignatures は断る', async () => {
    const outputPath = join(dir, 'never-016.pdf');
    const { isError, body } = await call('set_metadata', {
      inputPath: files.rewritten,
      outputPath,
      title: 'x',
      preserveSignatures: true,
    });
    expect(isError).toBe(true);
    expect(body.code).toBe('SIGNED_PDF');
    expect(body.detail?.byteRanges?.found).toBeGreaterThanOrEqual(1);
    expect(body.detail.byteRanges.doesNotFit).toBe(body.detail.byteRanges.found);
    expect(existsSync(outputPath)).toBe(false);
    expect(actionsOf(body)).not.toContain('retry_with_preserveSignatures');
    expect(actionsOf(body)).toContain('retry_with_allowBreakingSignatures');
  });

  it('SPEC-WRITER-COMMON-ERRORS-016 フラグが無いときの next_actions は allowBreakingSignatures だけ', async () => {
    const { body } = await call('set_metadata', {
      inputPath: files.rewritten,
      outputPath: join(dir, 'never-016b.pdf'),
      title: 'x',
    });
    expect(body.code).toBe('SIGNED_PDF');
    expect(actionsOf(body)).toEqual(['retry_with_allowBreakingSignatures']);
    expect(body.hint).toMatch(/before it was rewritten/i);
  });
});

describe('警告の文の単数形と複数形', () => {
  it('書き直した出力に署名辞書が 1 つ残るときは単数形で書く', () => {
    const [w] = rewrittenWarnings(1);
    expect(w).toMatch(
      /1 signature dictionary \(\/ByteRange\) remains in the output as it was\. Its /,
    );
    expect(w).not.toMatch(/\bremain\b|\bthey\b|\bTheir\b/);
  });

  it('2 つ以上残るときは複数形で書く', () => {
    const [w] = rewrittenWarnings(2);
    expect(w).toMatch(
      /2 signature dictionaries \(\/ByteRange\) remain in the output as they were\. Their /,
    );
  });

  it('合わない配列・判定しなかった配列が 1 つのときは単数形で書く', () => {
    const w = appendedWarnings({ found: 3, fits: 1, doesNotFit: 1, notChecked: 1 });
    expect(w[0]).toMatch(
      /^1 of the 3 \/ByteRange arrays in the input does not fit this file: it points /,
    );
    expect(w[1]).toMatch(
      /^1 of the 3 \/ByteRange arrays in the input was not checked .* because its \/SubFilter/,
    );
  });

  it('配列が 1 つだけで判定しなかったときは「the only」と書く', () => {
    const [w] = appendedWarnings({ found: 1, fits: 0, doesNotFit: 0, notChecked: 1 });
    expect(w).toMatch(/^The only \/ByteRange array in the input was not checked /);
  });

  it('2 つ以上のときは複数形で書く', () => {
    const w = appendedWarnings({ found: 5, fits: 1, doesNotFit: 2, notChecked: 2 });
    expect(w[0]).toMatch(
      /^2 of the 5 \/ByteRange arrays in the input do not fit this file: they point /,
    );
    expect(w[1]).toMatch(
      /^2 of the 5 \/ByteRange arrays in the input were not checked .* because their \/SubFilter/,
    );
  });
});
