/**
 * 入力の PDF の大きさの上限（SPEC-WRITER-COMMON-ERRORS-009・010・002。pdf-agent-stack#67）。
 *
 * 0.35.x までは上限が 100 MiB の定数で、`FILE_TOO_LARGE` は `error`・`code`・
 * `retryable: false` の 3 項目だった。ファイル全体を読んでから大きさを比べ、`merge_pdfs` は
 * 入力の合計に上限を当てていなかった。200 MiB の PDF はリポジトリに入れられないので、
 * 上限を 1 MiB・2 MiB に下げ、ここで組み立てた PDF で確かめる。
 */
import { existsSync } from 'node:fs';
import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_CEILING_ENV,
  MAX_FILE_SIZE_ENV,
  maxInputPdfBytes,
  maxInputPdfCeilingBytes,
} from '../src/constants.js';
import { buildServer } from '../src/server.js';

const MIB = 1024 * 1024;
const saved = process.env[MAX_FILE_SIZE_ENV];
const savedCeiling = process.env[MAX_FILE_SIZE_CEILING_ENV];

// biome-ignore lint/suspicious/noExplicitAny: エラーの本文を項目ごとに見る
type Body = any;

let client: Client;
const files = { big: '', oneOver: '', exact: '', halfA: '', halfB: '', small: '' };
const sizes = { big: 0, halfA: 0, halfB: 0 };
let n = 0;

/** 1 ページの PDF に、`padding` バイトの中身を持つストリームを 1 つ足す。 */
function paddedPdf(padding: number): Buffer {
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: Buffer | string) => {
    const b = typeof chunk === 'string' ? Buffer.from(chunk, 'latin1') : chunk;
    parts.push(b);
    length += b.length;
  };
  const object = (num: number, body: Buffer | string) => {
    offsets[num] = length;
    push(`${num} 0 obj\n`);
    push(body);
    push('\nendobj\n');
  };
  push('%PDF-1.7\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> >>');
  object(
    4,
    Buffer.concat([
      Buffer.from(`<< /Length ${padding} >>\nstream\n`, 'latin1'),
      Buffer.alloc(padding, 0x20),
      Buffer.from('\nendstream', 'latin1'),
    ]),
  );
  const xref = length;
  push('xref\n0 5\n0000000000 65535 f \n');
  for (let num = 1; num <= 4; num++) push(`${String(offsets[num]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** ちょうど `target` バイトの PDF（`/Length` の桁数で前後するので、合うまで詰め物を直す）。 */
function pdfOfSize(target: number): Buffer {
  let padding = target - paddedPdf(0).length;
  for (let i = 0; i < 5; i++) {
    const bytes = paddedPdf(padding);
    if (bytes.length === target) return bytes;
    padding -= bytes.length - target;
  }
  throw new Error(`could not build a PDF of exactly ${target} bytes`);
}

function setLimit(value: string | undefined) {
  if (value === undefined) delete process.env[MAX_FILE_SIZE_ENV];
  else process.env[MAX_FILE_SIZE_ENV] = value;
}

async function call(tool: string, args: Record<string, unknown>) {
  const outputFile = `file-size-limit-${process.pid}-${n++}.pdf`;
  const res = (await client.callTool({
    name: tool,
    arguments: { ...args, outputFile, overwrite: true },
  })) as { isError?: boolean; content: { type: string; text: string }[] };
  const text = res.content[0].text;
  let body: Body;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return {
    isError: res.isError === true,
    text,
    body,
    wrote: existsSync(join(process.env.PDF_OUTPUT_DIR as string, outputFile)),
  };
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'file-size-limit-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pwm-size-'));
  for (const key of Object.keys(files) as (keyof typeof files)[])
    files[key] = join(dir, `${key}.pdf`);
  await writeFile(files.big, paddedPdf(Math.floor(1.2 * MIB)));
  await writeFile(files.oneOver, pdfOfSize(MIB + 1));
  await writeFile(files.exact, pdfOfSize(MIB));
  await writeFile(files.halfA, paddedPdf(Math.floor(0.6 * MIB)));
  await writeFile(files.halfB, paddedPdf(Math.floor(0.6 * MIB) + 7));
  await writeFile(files.small, paddedPdf(100));
  sizes.big = (await stat(files.big)).size;
  sizes.halfA = (await stat(files.halfA)).size;
  sizes.halfB = (await stat(files.halfB)).size;
});

function setCeiling(value: string | undefined) {
  if (value === undefined) delete process.env[MAX_FILE_SIZE_CEILING_ENV];
  else process.env[MAX_FILE_SIZE_CEILING_ENV] = value;
}

afterEach(() => {
  setLimit(saved);
  setCeiling(savedCeiling);
});

describe('SPEC-WRITER-COMMON-ERRORS-009 入力の PDF の大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く', () => {
  it('対照: 設定が無いとき、1.2 MiB の PDF は編集できる', async () => {
    setLimit(undefined);
    const res = await call('set_metadata', { inputPath: files.big, title: 't' });
    expect(res.isError, res.text).toBe(false);
    expect(res.wrote).toBe(true);
  });

  it('SPEC-WRITER-COMMON-ERRORS-009 上限を超える PDF は、大きさと上限をバイト数で書く', async () => {
    setLimit('1');
    const res = await call('set_metadata', { inputPath: files.big, title: 't' });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
    // 0.42.0 から天井（allowLargeFile で編集できる大きさ）も書く（COMMON-ERRORS-020）
    expect(res.body.detail).toEqual({
      sizeBytes: sizes.big,
      limitBytes: 1048576,
      envVar: 'PDF_WRITER_MAX_FILE_SIZE_MB',
      ceilingBytes: 1073741824,
    });
    expect(res.body.error).toContain('1,048,576 bytes (1 MiB)');
    expect(res.body.error).toContain(`${sizes.big.toLocaleString('en-US')} bytes`);
    expect(res.body.hint).toContain('PDF_WRITER_MAX_FILE_SIZE_MB');
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-009 上限を 1 バイトだけ超える PDF でも、文の中の大きさと上限は別の数になる', async () => {
    expect((await stat(files.oneOver)).size).toBe(1_048_577);
    setLimit('1');
    const res = await call('set_metadata', { inputPath: files.oneOver, title: 't' });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.error).toContain('1,048,577 bytes');
    expect(res.body.error).toContain('1,048,576 bytes');
    // 0.42.0 から raise_size_limit の前に allow_large_file（COMMON-ERRORS-020）
    expect(res.body.next_actions).toEqual([
      {
        action: 'allow_large_file',
        reason: expect.stringContaining('allowLargeFile'),
        example: { arguments: { allowLargeFile: true } },
      },
      {
        action: 'raise_size_limit',
        reason: expect.stringContaining('PDF_WRITER_MAX_FILE_SIZE_MB'),
        example: { env: { PDF_WRITER_MAX_FILE_SIZE_MB: '2' } },
      },
    ]);

    // 対照: ちょうど上限の大きさの PDF は断らない
    const ok = await call('set_metadata', { inputPath: files.exact, title: 't' });
    expect(ok.isError, ok.text).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-009 案内された値にすると同じ PDF を編集できる', async () => {
    setLimit('1');
    const refused = await call('set_metadata', { inputPath: files.big, title: 't' });
    const raise = (refused.body.next_actions as Body[]).find(
      (a) => a.action === 'raise_size_limit',
    );
    setLimit(raise.example.env.PDF_WRITER_MAX_FILE_SIZE_MB);
    const res = await call('set_metadata', { inputPath: files.big, title: 't' });
    expect(res.isError, res.text).toBe(false);
    expect(res.wrote).toBe(true);
  });

  it('SPEC-WRITER-COMMON-ERRORS-009 設定が無いときの上限は 200 MiB', () => {
    setLimit(undefined);
    expect(maxInputPdfBytes()).toBe(209715200);
  });

  it('SPEC-WRITER-COMMON-ERRORS-009 正の数でない値は既定として扱う', () => {
    for (const value of ['abc', '0', '-5', '']) {
      setLimit(value);
      expect(maxInputPdfBytes(), JSON.stringify(value)).toBe(209715200);
    }
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-010 merge_pdfs は入力の大きさの合計にも上限を当てる', () => {
  it('SPEC-WRITER-COMMON-ERRORS-010 1 つずつは上限の内でも、合計が超えれば断る', async () => {
    setLimit('1');
    const res = await call('merge_pdfs', { inputPaths: [files.halfA, files.halfB] });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
    expect(res.body.detail).toEqual({
      reason: 'TOTAL_INPUT_SIZE',
      argument: 'inputPaths',
      sizeBytes: sizes.halfA + sizes.halfB,
      limitBytes: 1048576,
      envVar: 'PDF_WRITER_MAX_FILE_SIZE_MB',
      ceilingBytes: 1073741824,
    });
    expect(res.body.error).toContain('The 2 input files total');
    expect(res.body.error).toContain(
      `${(sizes.halfA + sizes.halfB).toLocaleString('en-US')} bytes`,
    );
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-010 合計が上限の内なら結合できる', async () => {
    setLimit('2');
    const res = await call('merge_pdfs', { inputPaths: [files.halfA, files.halfB] });
    expect(res.isError, res.text).toBe(false);
    expect(res.wrote).toBe(true);
  });

  it('SPEC-WRITER-COMMON-ERRORS-010 1 つが単独で上限を超えるときは、そのファイルについて断る', async () => {
    setLimit('1');
    const res = await call('merge_pdfs', { inputPaths: [files.small, files.big] });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail.reason).toBeUndefined();
    expect(res.body.detail.sizeBytes).toBe(sizes.big);
    expect(res.body.error).toContain('The file is');
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-002 retryable は code ごとに 1 つの値にする', () => {
  it('SPEC-WRITER-COMMON-ERRORS-002 大きさの上限は環境変数で変えられるので再試行できる', async () => {
    setLimit('1');
    const res = await call('rotate_pages', { inputPath: files.big, rotation: 90 });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
  });
});

/** 出力のファイルの中身（比べるため） */
async function written(res: { body: Body }): Promise<Buffer> {
  const { readFile } = await import('node:fs/promises');
  return readFile(res.body.path);
}

describe('SPEC-WRITER-COMMON-ERRORS-019 基準を超える入力は allowLargeFile で 1 回ごとに承諾して編集する', () => {
  it('SPEC-WRITER-COMMON-ERRORS-019 allowLargeFile を付けると基準を超える入力を編集する', async () => {
    // 対照: 基準を上げて同じ引数で書いた出力
    setLimit('2');
    const raised = await call('rotate_pages', { inputPath: files.big, rotation: 90 });
    expect(raised.isError, raised.text).toBe(false);
    expect(raised.body).not.toHaveProperty('largeFile');

    setLimit('1');
    const res = await call('rotate_pages', {
      inputPath: files.big,
      rotation: 90,
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.wrote).toBe(true);
    expect(res.body.largeFile).toEqual({
      sizeBytes: sizes.big,
      limitBytes: 1048576,
      ceilingBytes: 1073741824,
      consent: 'argument',
    });
    expect(res.body.warnings.join(' ')).toContain('allowLargeFile');
    expect(res.body.warnings.join(' ')).toContain(
      `the input is ${sizes.big.toLocaleString('en-US')} bytes`,
    );
    expect((await written(res)).equals(await written(raised))).toBe(true);
  });

  it('SPEC-WRITER-COMMON-ERRORS-019 merge_pdfs は合計に当てる', async () => {
    setLimit('1');
    const res = await call('merge_pdfs', {
      inputPaths: [files.halfA, files.halfB],
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.body.largeFile.sizeBytes).toBe(sizes.halfA + sizes.halfB);
    // warnings の文も合計として書く（0.42.0 は 1 つの入力のように「the input is」と書いていた）
    const note = (res.body.warnings as string[]).find((w) => w.startsWith('allowLargeFile'));
    expect(note).toContain(
      `the inputs total ${(sizes.halfA + sizes.halfB).toLocaleString('en-US')} bytes`,
    );
    expect(note).not.toContain('the input is');
  });

  it('SPEC-WRITER-COMMON-ERRORS-019 承諾は次の呼び出しに持ち越さない', async () => {
    setLimit('1');
    const allowed = await call('rotate_pages', {
      inputPath: files.big,
      rotation: 90,
      allowLargeFile: true,
    });
    expect(allowed.isError, allowed.text).toBe(false);
    const res = await call('rotate_pages', { inputPath: files.big, rotation: 90 });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-019 基準以下の編集には largeFile を置かない', async () => {
    setLimit('1');
    const res = await call('rotate_pages', {
      inputPath: files.small,
      rotation: 90,
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.body).not.toHaveProperty('largeFile');
  });

  it('SPEC-WRITER-COMMON-ERRORS-019 範囲ごとに読まない増分更新・ページの複製の編集にも当たる', async () => {
    setLimit('1');
    for (const [tool, args] of [
      ['set_metadata', { title: 't' }],
      ['extract_pages', { pages: '1' }],
    ] as const) {
      const res = await call(tool, { inputPath: files.big, ...args, allowLargeFile: true });
      expect(res.isError, `${tool}: ${res.text}`).toBe(false);
      expect(res.body.largeFile?.sizeBytes, tool).toBe(sizes.big);
    }
  });

  it('SPEC-WRITER-COMMON-ERRORS-019 入力を開く編集のツールは allowLargeFile を受け取る', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      const properties = Object.keys(tool.inputSchema.properties ?? {});
      const opensInput = properties.includes('inputPath') || properties.includes('inputPaths');
      expect(properties.includes('allowLargeFile'), tool.name).toBe(opensInput);
    }
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-020 allowLargeFile が無いときの FILE_TOO_LARGE は、呼び直す手を先に案内する', () => {
  it('SPEC-WRITER-COMMON-ERRORS-020 呼び直す手を先に案内する', async () => {
    setLimit('1');
    const res = await call('rotate_pages', { inputPath: files.big, rotation: 90 });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect((res.body.next_actions as Body[]).map((a) => a.action)).toEqual([
      'allow_large_file',
      'raise_size_limit',
    ]);
    expect(res.body.next_actions[0].example).toEqual({ arguments: { allowLargeFile: true } });
    expect(res.body.detail.ceilingBytes).toBe(1073741824);
    expect(res.wrote).toBe(false);
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-021 天井は環境変数で決め、allowLargeFile でも超えない', () => {
  it('SPEC-WRITER-COMMON-ERRORS-021 天井を超える入力は allowLargeFile でも断る', async () => {
    setLimit('1');
    setCeiling('1');
    const res = await call('rotate_pages', {
      inputPath: files.big,
      rotation: 90,
      allowLargeFile: true,
    });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
    expect(res.body.detail).toEqual({
      reason: 'OVER_CEILING',
      sizeBytes: sizes.big,
      limitBytes: 1048576,
      envVar: 'PDF_WRITER_MAX_FILE_SIZE_MB',
      ceilingBytes: 1048576,
      ceilingEnvVar: 'PDF_WRITER_MAX_FILE_SIZE_CEILING_MB',
    });
    const actions = res.body.next_actions as Body[];
    expect(actions.map((a) => a.action)).toEqual(['raise_size_ceiling']);
    expect(actions[0].example).toEqual({ env: { PDF_WRITER_MAX_FILE_SIZE_CEILING_MB: '2' } });
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-021 merge_pdfs の合計が天井を超えるときも OVER_CEILING', async () => {
    setLimit('1');
    setCeiling('1');
    const res = await call('merge_pdfs', {
      inputPaths: [files.halfA, files.halfB],
      allowLargeFile: true,
    });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail.reason).toBe('OVER_CEILING');
    expect(res.body.detail.argument).toBe('inputPaths');
    expect(res.body.detail.sizeBytes).toBe(sizes.halfA + sizes.halfB);
    expect(res.body.error).toContain('The 2 input files total');
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-021 案内された天井にすると編集できる', async () => {
    setLimit('1');
    setCeiling('1');
    const refused = await call('rotate_pages', {
      inputPath: files.big,
      rotation: 90,
      allowLargeFile: true,
    });
    setCeiling(refused.body.next_actions[0].example.env.PDF_WRITER_MAX_FILE_SIZE_CEILING_MB);
    const res = await call('rotate_pages', {
      inputPath: files.big,
      rotation: 90,
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-021 設定が無いときの天井は 1 GiB', () => {
    setLimit(undefined);
    setCeiling(undefined);
    expect(maxInputPdfCeilingBytes()).toBe(1073741824);
    for (const value of ['abc', '0', '-5', '']) {
      setCeiling(value);
      expect(maxInputPdfCeilingBytes(), JSON.stringify(value)).toBe(1073741824);
    }
  });

  it('SPEC-WRITER-COMMON-ERRORS-021 基準より小さい天井は基準にそろえる', () => {
    setLimit('300');
    setCeiling('100');
    expect(maxInputPdfCeilingBytes()).toBe(314572800);
  });
});
