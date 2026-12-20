/**
 * SPEC-WRITER-LOCATIONS-001〜006: 読める場所（入力の置き場所・出力先）と、書く場所（出力先）（0.35.0）。
 *
 * MCP から呼ばれる `toolHandlers`（公開の引数を検査して内部の引数に直す）と、`buildServer` の
 * `tools/list`・`instructions` で確かめる。フォントは描画しない（ASCII だけ）ので
 * TEST_FONT_PATH 無しで通る。
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toStructuredError } from '../src/errors.js';
import { buildServer } from '../src/server.js';
import { locationsStartupNote } from '../src/services/locations.js';
import { toolHandlers } from '../src/tools/handlers.js';
import { PUBLIC_PATH_ARGUMENTS } from '../src/tools/public-args.js';

const MARKER = 'MARKER-OUTSIDE-SECRET-7f3a';
const ENV_KEYS = [
  'PDF_INPUT_DIRS',
  'PDF_OUTPUT_DIR',
  'PDF_WRITER_ALLOWED_DIRS',
  'PDF_AGENT_STACK_CONFIG',
] as const;
let saved: Record<string, string | undefined>;
let root: string;
/** 入力の置き場所 */
let IN: string;
/** 出力先 */
let OUT: string;
/** どちらでもない場所 */
let O: string;

function mk(name: string): string {
  const d = join(root, name);
  mkdirSync(d, { recursive: true });
  return d;
}

/** ツールを呼び、失敗したら family のエラーの形にして返す */
async function call(
  tool: string,
  args: Record<string, unknown>,
): Promise<
  { ok: true; result: unknown } | { ok: false; error: ReturnType<typeof toStructuredError> }
> {
  try {
    return { ok: true, result: await toolHandlers[tool]?.(args) };
  } catch (e) {
    return { ok: false, error: toStructuredError(e) };
  }
}

/** `dir` に PDF を作る（出力先を一時的に `dir` にする） */
async function makePdf(dir: string, name: string): Promise<string> {
  const before = process.env.PDF_OUTPUT_DIR;
  process.env.PDF_OUTPUT_DIR = dir;
  const r = await call('create_text_pdf', { text: 'hello', outputFile: name, overwrite: true });
  process.env.PDF_OUTPUT_DIR = before;
  if (!r.ok) throw new Error(`could not make a PDF: ${JSON.stringify(r.error)}`);
  return join(dir, name);
}

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pwm-locations-')));
  IN = mk('in');
  OUT = mk('out');
  O = mk('other');
  process.env.PDF_INPUT_DIRS = IN;
  process.env.PDF_OUTPUT_DIR = OUT;
  delete process.env.PDF_WRITER_ALLOWED_DIRS;
  process.env.PDF_AGENT_STACK_CONFIG = join(root, 'no-such-config.json');
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('SPEC-WRITER-LOCATIONS-001 読んでよい場所の外のファイルを読まない', () => {
  it('SPEC-WRITER-LOCATIONS-001 外のファイルを attachmentPath に渡すと、読まずに断る', async () => {
    const input = await makePdf(IN, 'in.pdf');
    writeFileSync(join(O, 'secret.txt'), MARKER);
    const r = await call('attach_file', {
      inputPath: input,
      attachmentPath: join(O, 'secret.txt'),
      outputFile: 'out.pdf',
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(r.error.detail?.argument).toBe('attachmentPath');
    expect(existsSync(join(OUT, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-LOCATIONS-001 中に置いたシンボリックリンクが外を指していれば断る', async () => {
    const input = await makePdf(IN, 'in.pdf');
    writeFileSync(join(O, 'deep-hidden-name.txt'), MARKER);
    const link = join(IN, 'innocent.txt');
    try {
      symlinkSync(join(O, 'deep-hidden-name.txt'), link);
    } catch {
      return; // シンボリックリンクを作れない環境では飛ばす
    }
    const r = await call('attach_file', { inputPath: input, attachmentPath: link });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(JSON.stringify(r)).not.toContain('deep-hidden-name');
  });

  it('SPEC-WRITER-LOCATIONS-001 名前の前半だけが同じ隣のフォルダーは外とする', async () => {
    const other = mk('in-other');
    const input = await makePdf(other, 'a.pdf');
    const r = await call('rotate_pages', { inputPath: input, rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.argument).toBe('inputPath');
  });

  it('SPEC-WRITER-LOCATIONS-001 inputPaths の要素も 1 つずつ確かめる', async () => {
    const a = await makePdf(IN, 'a.pdf');
    const b = await makePdf(O, 'b.pdf');
    const r = await call('merge_pdfs', { inputPaths: [a, b], outputFile: 'merged.pdf' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.argument).toBe('inputPaths/1');
  });

  it('SPEC-WRITER-LOCATIONS-001 中のファイルと出力先のファイルは読む', async () => {
    const input = await makePdf(OUT, 'made.pdf');
    writeFileSync(join(IN, 'data.txt'), 'inside');
    const r = await call('attach_file', {
      inputPath: input,
      attachmentPath: join(IN, 'data.txt'),
      outputFile: 'attached.pdf',
    });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.ok && r.result)).toContain('data.txt');
  });
});

describe('SPEC-WRITER-LOCATIONS-002 読むパスの相対パスは、入力の置き場所と出力先を基準に解決する', () => {
  it('SPEC-WRITER-LOCATIONS-002 相対パスは入力の置き場所と出力先を基準に解決する', async () => {
    await makePdf(IN, 'a.pdf');
    await makePdf(OUT, 'b.pdf');
    const r = await call('merge_pdfs', { inputPaths: ['a.pdf', 'b.pdf'], outputFile: 'ab.pdf' });
    expect(r.ok).toBe(true);
    expect(existsSync(join(OUT, 'ab.pdf'))).toBe(true);
  });

  it('SPEC-WRITER-LOCATIONS-002 2 か所で見つかる相対パスは候補を示して断る', async () => {
    await makePdf(IN, 'same.pdf');
    await makePdf(OUT, 'same.pdf');
    const r = await call('rotate_pages', { inputPath: 'same.pdf', rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('AMBIGUOUS_PATH');
    expect(r.error.detail?.candidates).toEqual([join(IN, 'same.pdf'), join(OUT, 'same.pdf')]);
  });

  it('SPEC-WRITER-LOCATIONS-002 見つからない相対パスは DOC_NOT_FOUND', async () => {
    const r = await call('rotate_pages', { inputPath: 'no-such.pdf', rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('DOC_NOT_FOUND');
    expect(r.error.detail?.reason).toBe('NOT_FOUND_IN_LOCATIONS');
  });

  it('SPEC-WRITER-LOCATIONS-002 .. を含む相対パスは断る', async () => {
    await makePdf(O, 'a.pdf');
    const r = await call('rotate_pages', { inputPath: '../other/a.pdf', rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_LOCATIONS');
  });
});

describe('SPEC-WRITER-LOCATIONS-003 書くのは出力先の中だけで、既存のファイルは overwrite のときだけ置き換える', () => {
  it('SPEC-WRITER-LOCATIONS-003 outputFile は出力先からの相対パスで、まだ無いフォルダーは作る', async () => {
    const r = await call('create_text_pdf', { text: 'x', outputFile: '2026/12/out.pdf' });
    expect(r.ok).toBe(true);
    expect(existsSync(join(OUT, '2026', '12', 'out.pdf'))).toBe(true);
  });

  it('SPEC-WRITER-LOCATIONS-003 絶対パスと .. は outputFile に使えない', async () => {
    for (const outputFile of [join(O, 'out.pdf'), '../other/out.pdf']) {
      const r = await call('create_text_pdf', { text: 'x', outputFile });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.detail?.reason).toBe('INVALID_OUTPUT_NAME');
    }
    expect(existsSync(join(O, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-LOCATIONS-003 拡張子が .pdf でない outputFile は断る', async () => {
    const r = await call('create_text_pdf', { text: 'x', outputFile: 'out.txt' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('INVALID_OUTPUT_NAME');
  });

  it('SPEC-WRITER-LOCATIONS-003 出力先の中のリンクが外を指していれば書かない', async () => {
    try {
      symlinkSync(O, join(OUT, 'link'));
    } catch {
      return;
    }
    const r = await call('create_text_pdf', { text: 'x', outputFile: 'link/out.pdf' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_OUTPUT_DIR');
    expect(existsSync(join(O, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-LOCATIONS-003 既存のファイルは overwrite が無ければ置き換えない', async () => {
    writeFileSync(join(OUT, 'keep.pdf'), 'ORIGINAL');
    const r = await call('create_text_pdf', { text: 'x', outputFile: 'keep.pdf' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('OUTPUT_EXISTS');
    expect(readFileSync(join(OUT, 'keep.pdf'), 'utf8')).toBe('ORIGINAL');
  });

  it('SPEC-WRITER-LOCATIONS-003 overwrite が true なら置き換える', async () => {
    writeFileSync(join(OUT, 'replace.pdf'), 'ORIGINAL');
    const r = await call('create_text_pdf', {
      text: 'x',
      outputFile: 'replace.pdf',
      overwrite: true,
    });
    expect(r.ok).toBe(true);
    expect(readFileSync(join(OUT, 'replace.pdf'), 'latin1').startsWith('%PDF-')).toBe(true);
  });

  it('SPEC-WRITER-LOCATIONS-003 split_pdf は outputFolder に書き、既存の部品があれば何も書かない', async () => {
    const input = await makePdf(IN, 'in.pdf');
    const first = await call('split_pdf', {
      inputPath: input,
      ranges: ['1'],
      outputFolder: 'parts',
    });
    expect(first.ok).toBe(true);
    expect(existsSync(join(OUT, 'parts', 'in-part1.pdf'))).toBe(true);
    const again = await call('split_pdf', {
      inputPath: input,
      ranges: ['1'],
      outputFolder: 'parts',
    });
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error.detail?.reason).toBe('OUTPUT_EXISTS');
    expect(again.error.detail?.argument).toBe('outputFolder');
  });

  it('SPEC-WRITER-LOCATIONS-003 split_pdf の prefix にフォルダーの区切りは使えない', async () => {
    const input = await makePdf(IN, 'in.pdf');
    const r = await call('split_pdf', {
      inputPath: input,
      ranges: ['1'],
      outputFolder: '.',
      prefix: '../other/x',
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(existsSync(join(O, 'x1.pdf'))).toBe(false);
  });
});

describe('SPEC-WRITER-LOCATIONS-004 設定は必須とし、無ければパスを伴う呼び出しを断る', () => {
  it('SPEC-WRITER-LOCATIONS-004 どちらも無ければ、読むパスを断る', async () => {
    const input = await makePdf(IN, 'in.pdf');
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_OUTPUT_DIR;
    const r = await call('rotate_pages', { inputPath: input, rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('LOCATIONS_NOT_SET');
    expect(r.error.detail?.inputDirs).toEqual([]);
    expect(r.error.hint).toContain('PDF_INPUT_DIRS');
  });

  it('SPEC-WRITER-LOCATIONS-004 出力先が無ければ outputFile を断る', async () => {
    delete process.env.PDF_OUTPUT_DIR;
    const r = await call('create_text_pdf', { text: 'x', outputFile: 'out.pdf' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTPUT_DIR_NOT_SET');
    expect(r.error.hint).toContain('PDF_OUTPUT_DIR');
  });

  it('SPEC-WRITER-LOCATIONS-004 設定が無くても、パスを渡さない作成は通る', async () => {
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_OUTPUT_DIR;
    const r = await call('create_text_pdf', { text: 'x' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.ok && r.result)).toContain('base64');
  });

  it('SPEC-WRITER-LOCATIONS-004 環境変数が無いとき、設定ファイルの inputDirs と outputDir を読む', async () => {
    const input = await makePdf(IN, 'in.pdf');
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_OUTPUT_DIR;
    const config = join(root, 'config.json');
    writeFileSync(config, JSON.stringify({ inputDirs: [IN], outputDir: OUT }));
    process.env.PDF_AGENT_STACK_CONFIG = config;
    const r = await call('rotate_pages', {
      inputPath: 'in.pdf',
      rotation: 90,
      outputFile: 'r.pdf',
    });
    expect(r.ok).toBe(true);
    expect(existsSync(join(OUT, 'r.pdf'))).toBe(true);
  });

  it('SPEC-WRITER-LOCATIONS-004 入力の置き場所は複数書ける', async () => {
    const extra = mk('in2');
    const input = await makePdf(extra, 'in.pdf');
    process.env.PDF_INPUT_DIRS = [IN, extra].join(delimiter);
    const r = await call('rotate_pages', { inputPath: input, rotation: 90, outputFile: 'r.pdf' });
    expect(r.ok).toBe(true);
  });
});

describe('SPEC-WRITER-LOCATIONS-005 設定が無いことと 0.34.0 の allowedDirs を、起動時とクライアントへの説明で知らせる', () => {
  async function instructions(): Promise<string> {
    const server = buildServer();
    const client = new Client({ name: 'locations-test', version: '0' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(s), client.connect(c)]);
    const text = client.getInstructions() ?? '';
    await client.close();
    return text;
  }

  it('SPEC-WRITER-LOCATIONS-005 設定が無いとき、instructions の先頭で知らせる', async () => {
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_OUTPUT_DIR;
    const text = await instructions();
    expect(text.startsWith('IMPORTANT — NOT CONFIGURED')).toBe(true);
    expect(text).toContain('PDF_INPUT_DIRS');
    expect(text).toContain('no-such-config.json');
  });

  it('SPEC-WRITER-LOCATIONS-005 設定があれば、知らせる文は無い', async () => {
    expect(await instructions()).not.toContain('NOT CONFIGURED');
  });

  it('SPEC-WRITER-LOCATIONS-005 0.34.0 の allowedDirs は読み替えず、起動時に警告する', async () => {
    const input = await makePdf(IN, 'in.pdf');
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_OUTPUT_DIR;
    process.env.PDF_WRITER_ALLOWED_DIRS = IN;
    const r = await call('rotate_pages', { inputPath: input, rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('LOCATIONS_NOT_SET');
    expect(locationsStartupNote(undefined, { writes: true })).toContain('no longer read');
  });
});

describe('SPEC-WRITER-LOCATIONS-006 公開する引数は outputFile と outputFolder で、任意の書き先を取らない', () => {
  // biome-ignore lint/suspicious/noExplicitAny: tools/list の応答を動的に調べる
  async function listTools(): Promise<any[]> {
    const server = buildServer();
    const client = new Client({ name: 'locations-list', version: '0' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(s), client.connect(c)]);
    const { tools } = await client.listTools();
    await client.close();
    return tools;
  }

  it('SPEC-WRITER-LOCATIONS-006 outputPath と outputDir は tools/list に無い', async () => {
    for (const t of await listTools()) {
      const props = Object.keys(t.inputSchema.properties ?? {});
      expect(props, t.name).not.toContain('outputPath');
      expect(props, t.name).not.toContain('outputDir');
    }
  });

  it('SPEC-WRITER-LOCATIONS-006 outputPath を渡すと断る', async () => {
    const r = await call('create_text_pdf', { text: 'x', outputPath: join(O, 'out.pdf') });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(existsSync(join(O, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-LOCATIONS-006 パスらしい引数は、すべて検査の一覧にある', async () => {
    const found = new Set<string>();
    for (const t of await listTools()) {
      for (const [name, schema] of Object.entries(t.inputSchema.properties ?? {})) {
        // 真偽値は値がパスにならない（0.42.0 の allowLargeFile は名前に File を含む）
        if ((schema as { type?: unknown }).type === 'boolean') continue;
        if (/path|dir|file|folder/i.test(name)) found.add(name);
      }
    }
    expect([...found].sort()).toEqual([...PUBLIC_PATH_ARGUMENTS].sort());
  });
});

describe('SPEC-WRITER-LOCATIONS-002 外を指すシンボリックリンク（相対パス）', () => {
  it('SPEC-WRITER-LOCATIONS-002 外を指すシンボリックリンクの相対パスは OUTSIDE_LOCATIONS で断る', async () => {
    writeFileSync(join(O, 'deep-hidden-name.pdf'), MARKER);
    try {
      symlinkSync(join(O, 'deep-hidden-name.pdf'), join(IN, 'innocent.pdf'));
    } catch {
      return; // シンボリックリンクを作れない環境では飛ばす
    }
    const r = await call('rotate_pages', { inputPath: 'innocent.pdf', rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(r.error.detail?.argument).toBe('inputPath');
    expect(JSON.stringify(r)).not.toContain('deep-hidden-name');
    expect(JSON.stringify(r)).not.toContain(MARKER);
  });

  it('SPEC-WRITER-LOCATIONS-002 外を指すフォルダーのリンクの下は、ファイルが無くても OUTSIDE_LOCATIONS で断る', async () => {
    try {
      symlinkSync(O, join(IN, 'linked'));
    } catch {
      return;
    }
    const r = await call('rotate_pages', { inputPath: 'linked/no-such-file.pdf', rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(JSON.stringify(r)).not.toContain(O);
  });
});

describe('SPEC-WRITER-LOCATIONS-006 0.34.0 までの引数を渡すと、代わりの引数を案内する', () => {
  async function callOverMcp(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ isError: boolean; text: string }> {
    const server = buildServer();
    const client = new Client({ name: 'locations-removed', version: '0' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(s), client.connect(c)]);
    try {
      const r = await client.callTool({ name, arguments: args });
      // biome-ignore lint/suspicious/noExplicitAny: 応答の content を読む
      const text = ((r.content as any[]) ?? []).map((x) => x.text ?? '').join('\n');
      return { isError: r.isError === true, text };
    } catch (e) {
      return { isError: true, text: e instanceof Error ? e.message : String(e) };
    } finally {
      await client.close();
    }
  }

  it('SPEC-WRITER-LOCATIONS-006 outputPath を渡すと outputFile を案内する', async () => {
    const r = await callOverMcp('create_text_pdf', { text: 'x', outputPath: join(O, 'out.pdf') });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('"outputPath" was removed in 0.35.0');
    expect(r.text).toContain('"outputFile"');
    expect(existsSync(join(O, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-LOCATIONS-006 split_pdf に outputDir を渡すと outputFolder を案内する', async () => {
    const input = await makePdf(IN, 'in.pdf');
    const r = await callOverMcp('split_pdf', { inputPath: input, ranges: ['1'], outputDir: O });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('"outputDir" was removed in 0.35.0');
    expect(r.text).toContain('"outputFolder"');
  });

  it('SPEC-WRITER-LOCATIONS-006 ほかの宣言に無いキーは今までどおり Unrecognized key', async () => {
    const r = await callOverMcp('create_text_pdf', { text: 'x', noSuchKey: 1 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('Unrecognized key: "noSuchKey"');
  });
});
