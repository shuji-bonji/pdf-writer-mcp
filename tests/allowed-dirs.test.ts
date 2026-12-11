/**
 * SPEC-WRITER-ALLOWED-DIRS-001〜005: ツールの引数で読み書きしてよいフォルダー。
 *
 * MCP から呼ばれる `toolHandlers`（パスの検査を通る）と、`buildServer` の `tools/list`・
 * `instructions` で確かめる。フォントは描画しない（ASCII だけ）ので TEST_FONT_PATH 無しで通る。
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
import { toolHandlers } from '../src/tools/handlers.js';
import { PATH_ARGUMENTS } from '../src/utils/allowed-dirs.js';

const MARKER = 'MARKER-OUTSIDE-SECRET-7f3a';
const ENV = 'PDF_WRITER_ALLOWED_DIRS';
let saved: Record<string, string | undefined>;
let root: string;
let A: string;
let B: string;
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

async function makePdf(path: string): Promise<void> {
  const saveEnv = process.env[ENV];
  process.env[ENV] = root;
  const r = await call('create_text_pdf', { text: 'hello', outputPath: path });
  process.env[ENV] = saveEnv;
  if (!r.ok) throw new Error(`could not make a PDF: ${JSON.stringify(r.error)}`);
}

beforeEach(() => {
  saved = { [ENV]: process.env[ENV], PDF_AGENT_STACK_CONFIG: process.env.PDF_AGENT_STACK_CONFIG };
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pwm-allowed-')));
  A = mk('A');
  B = mk('B');
  O = mk('O');
  process.env.PDF_AGENT_STACK_CONFIG = join(root, 'no-such-config.json');
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('SPEC-WRITER-ALLOWED-DIRS-001 許可したディレクトリの外のファイルを読まない', () => {
  it('SPEC-WRITER-ALLOWED-DIRS-001 外のファイルを attachmentPath に渡すと、読まずに断る', async () => {
    await makePdf(join(A, 'in.pdf'));
    writeFileSync(join(O, 'secret.txt'), MARKER);
    process.env[ENV] = A;
    const out = join(A, 'out.pdf');
    const r = await call('attach_file', {
      inputPath: join(A, 'in.pdf'),
      attachmentPath: join(O, 'secret.txt'),
      outputPath: out,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('OUTSIDE_ALLOWED_DIRS');
    expect(r.error.detail?.argument).toBe('attachmentPath');
    expect(existsSync(out)).toBe(false);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-001 中に置いたシンボリックリンクが外を指していれば断る', async () => {
    await makePdf(join(A, 'in.pdf'));
    writeFileSync(join(O, 'secret.txt'), MARKER);
    const link = join(A, 'link.txt');
    try {
      symlinkSync(join(O, 'secret.txt'), link);
    } catch {
      return; // シンボリックリンクを作れない環境では飛ばす
    }
    process.env[ENV] = A;
    const r = await call('attach_file', {
      inputPath: join(A, 'in.pdf'),
      attachmentPath: link,
      outputPath: join(A, 'out.pdf'),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_ALLOWED_DIRS');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-001 名前の前半だけが同じ隣のディレクトリは外とする', async () => {
    const work = mk('work');
    const other = mk('work-other');
    await makePdf(join(other, 'a.pdf'));
    process.env[ENV] = work;
    const r = await call('rotate_pages', {
      inputPath: join(other, 'a.pdf'),
      rotation: 90,
      outputPath: join(work, 'out.pdf'),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.argument).toBe('inputPath');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-001 中のファイルは今までどおり読む', async () => {
    await makePdf(join(A, 'in.pdf'));
    writeFileSync(join(A, 'data.txt'), 'inside');
    process.env[ENV] = A;
    const r = await call('attach_file', {
      inputPath: join(A, 'in.pdf'),
      attachmentPath: join(A, 'data.txt'),
      outputPath: join(A, 'out.pdf'),
    });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.ok && r.result)).toContain('data.txt');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-001 inputPaths の要素も 1 つずつ確かめる', async () => {
    await makePdf(join(A, 'a.pdf'));
    await makePdf(join(O, 'b.pdf'));
    process.env[ENV] = A;
    const r = await call('merge_pdfs', {
      inputPaths: [join(A, 'a.pdf'), join(O, 'b.pdf')],
      outputPath: join(A, 'out.pdf'),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.argument).toBe('inputPaths/1');
  });
});

describe('SPEC-WRITER-ALLOWED-DIRS-002 許可したディレクトリの外には書かない', () => {
  it('SPEC-WRITER-ALLOWED-DIRS-002 外の既存のファイルを outputPath に渡しても、上書きしない', async () => {
    const victim = join(O, 'victim.rc');
    writeFileSync(victim, 'ORIGINAL');
    process.env[ENV] = A;
    const r = await call('create_text_pdf', { text: 'x', outputPath: victim });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.argument).toBe('outputPath');
    expect(readFileSync(victim, 'utf8')).toBe('ORIGINAL');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-002 外のまだ無いディレクトリを作らない', async () => {
    process.env[ENV] = A;
    const dir = join(O, 'new-dir');
    const r = await call('create_text_pdf', { text: 'x', outputPath: join(dir, 'out.pdf') });
    expect(r.ok).toBe(false);
    expect(existsSync(dir)).toBe(false);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-002 中に置いたディレクトリへのシンボリックリンクが外を指していれば書かない', async () => {
    const link = join(A, 'link');
    try {
      symlinkSync(O, link);
    } catch {
      return;
    }
    process.env[ENV] = A;
    const r = await call('create_text_pdf', { text: 'x', outputPath: join(link, 'out.pdf') });
    expect(r.ok).toBe(false);
    expect(existsSync(join(O, 'out.pdf'))).toBe(false);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-002 中のまだ無いディレクトリには作って書く', async () => {
    process.env[ENV] = A;
    const r = await call('create_text_pdf', { text: 'x', outputPath: join(A, 'new', 'out.pdf') });
    expect(r.ok).toBe(true);
    expect(existsSync(join(A, 'new', 'out.pdf'))).toBe(true);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-002 split_pdf の outputDir も確かめる', async () => {
    await makePdf(join(A, 'in.pdf'));
    process.env[ENV] = A;
    const r = await call('split_pdf', {
      inputPath: join(A, 'in.pdf'),
      ranges: ['1'],
      outputDir: join(O, 'parts'),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.argument).toBe('outputDir');
    expect(existsSync(join(O, 'parts'))).toBe(false);
  });
});

describe('SPEC-WRITER-ALLOWED-DIRS-003 断るときは、どの引数のどのパスかと、許可したディレクトリを返す', () => {
  it('SPEC-WRITER-ALLOWED-DIRS-003 断った本文に、引数の名前とパスと許可したディレクトリがある', async () => {
    await makePdf(join(A, 'in.pdf'));
    process.env[ENV] = A;
    const path = join(O, 'secret.txt');
    const r = await call('attach_file', { inputPath: join(A, 'in.pdf'), attachmentPath: path });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.argument).toBe('attachmentPath');
    expect(r.error.detail?.path).toBe(path);
    expect(r.error.detail?.allowedDirs).toEqual([A]);
    expect(r.error.hint).toContain(ENV);
    expect(r.error.retryable).toBe(true);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-003 リンクの先のパスを本文に書かない', async () => {
    await makePdf(join(A, 'in.pdf'));
    const hidden = join(O, 'deep-hidden-name.txt');
    writeFileSync(hidden, MARKER);
    const link = join(A, 'innocent.txt');
    try {
      symlinkSync(hidden, link);
    } catch {
      return;
    }
    process.env[ENV] = A;
    const r = await call('attach_file', { inputPath: join(A, 'in.pdf'), attachmentPath: link });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('deep-hidden-name');
  });
});

describe('SPEC-WRITER-ALLOWED-DIRS-004 設定は必須とし、設定が無ければパスを伴う呼び出しを断る', () => {
  it('SPEC-WRITER-ALLOWED-DIRS-004 設定が無いときは、外のファイルを添付せずに断る', async () => {
    await makePdf(join(A, 'in.pdf'));
    writeFileSync(join(O, 'secret.txt'), MARKER);
    delete process.env[ENV];
    const out = join(A, 'out.pdf');
    const r = await call('attach_file', {
      inputPath: join(A, 'in.pdf'),
      attachmentPath: join(O, 'secret.txt'),
      outputPath: out,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_ARGUMENT');
    expect(r.error.detail?.reason).toBe('ALLOWED_DIRS_NOT_SET');
    expect(r.error.detail?.allowedDirs).toEqual([]);
    expect(r.error.hint).toContain(ENV);
    expect(existsSync(out)).toBe(false);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-004 設定が無くても、パスを渡さない作成は通る', async () => {
    delete process.env[ENV];
    const r = await call('create_text_pdf', { text: 'x' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.ok && r.result)).toContain('base64');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-004 環境変数が無いとき、設定ファイルの allowedDirs を読む', async () => {
    delete process.env[ENV];
    const config = join(root, 'config.json');
    writeFileSync(config, JSON.stringify({ allowedDirs: [A] }));
    process.env.PDF_AGENT_STACK_CONFIG = config;
    const r = await call('create_text_pdf', { text: 'x', outputPath: join(A, 'out.pdf') });
    expect(r.ok).toBe(true);
    expect(existsSync(join(A, 'out.pdf'))).toBe(true);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-004 使える項目が無い値では、すべて断る', async () => {
    await makePdf(join(A, 'in.pdf'));
    process.env[ENV] = join(root, 'no-such-dir');
    const r = await call('rotate_pages', { inputPath: join(A, 'in.pdf'), rotation: 90 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.detail?.reason).toBe('OUTSIDE_ALLOWED_DIRS');
    expect(r.error.detail?.allowedDirs).toEqual([]);
  });

  it('SPEC-WRITER-ALLOWED-DIRS-004 複数の項目のどれかの中にあれば通る', async () => {
    await makePdf(join(A, 'in.pdf'));
    process.env[ENV] = [A, B].join(delimiter);
    const r = await call('rotate_pages', {
      inputPath: join(A, 'in.pdf'),
      rotation: 90,
      outputPath: join(B, 'out.pdf'),
    });
    expect(r.ok).toBe(true);
    expect(existsSync(join(B, 'out.pdf'))).toBe(true);
  });
});

describe('SPEC-WRITER-ALLOWED-DIRS-005 設定が無いことを、起動時とクライアントへの説明で知らせる', () => {
  async function instructions(): Promise<string> {
    const server = buildServer();
    const client = new Client({ name: 'allowed-dirs-test', version: '0' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(s), client.connect(c)]);
    const text = client.getInstructions() ?? '';
    await client.close();
    return text;
  }

  it('SPEC-WRITER-ALLOWED-DIRS-005 設定が無いとき、instructions の先頭で知らせる', async () => {
    delete process.env[ENV];
    const text = await instructions();
    expect(text.startsWith('IMPORTANT — NOT CONFIGURED')).toBe(true);
    expect(text).toContain(ENV);
    expect(text).toContain('no-such-config.json');
  });

  it('SPEC-WRITER-ALLOWED-DIRS-005 設定があれば、知らせる文は無い', async () => {
    process.env[ENV] = A;
    expect(await instructions()).not.toContain('NOT CONFIGURED');
  });
});

describe('パスの引数の一覧と tools/list の突き合わせ（tasks 4.1）', () => {
  it('inputSchema のパスらしい引数は、すべて検査の一覧にある', async () => {
    process.env[ENV] = A;
    const server = buildServer();
    const client = new Client({ name: 'allowed-dirs-list', version: '0' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(s), client.connect(c)]);
    const { tools } = await client.listTools();
    await client.close();
    const found = new Set<string>();
    for (const t of tools) {
      for (const [name, prop] of Object.entries(
        (t.inputSchema.properties ?? {}) as Record<string, { description?: string }>,
      )) {
        if (/path|dir/i.test(name) || /absolute path/i.test(prop.description ?? ''))
          found.add(name);
      }
    }
    expect([...found].sort()).toEqual([...PATH_ARGUMENTS].sort());
  });
});
