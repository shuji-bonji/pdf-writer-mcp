/**
 * 暗号化された PDF への増分更新（変更 encrypted-incremental-update。#95）。
 *
 * 検体は normativepdf の `encryptPdf`（`V` 5・`R` 6・`AESV3`、利用者パスワードは空）で作る。
 * 🔴 自分の出力を自分で読むだけのテストである（開き直すのは同じ normativepdf）。独立した読み手
 *    （qpdf・poppler・pdf-verify-mcp）での確認は、pyHanko で署名した検体で手元で行い、
 *    変更の record.md に書いた。
 */

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { dictGet, PdfDocumentEditor, writeFile as writeCos } from 'normativepdf';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import {
  aesV2Specimen,
  encryptedSpecimen,
  withMismatchedP,
  withXrefStreamUpdate,
} from './helpers/encrypted-specimens.js';
import { asPublic } from './helpers/public-args.js';
import { withSignatureField } from './helpers/signature-field.js';

let client: Client;
let dir: string;

// biome-ignore lint/suspicious/noExplicitAny: 応答の形そのものを検査する
type Body = any;

async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; body: Body }> {
  const result = (await client.callTool({ name, arguments: asPublic(args) })) as {
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
  };
  const text = result.content.find((c) => c.type === 'text')?.text ?? '';
  return { isError: result.isError === true, body: JSON.parse(text) };
}

const actionsOf = (body: Body): string[] =>
  (body.next_actions ?? []).map((a: { action: string }) => a.action);

const files = {
  all: '',
  allStream: '',
  allSigned: '',
  none: '',
  assembly: '',
  annot: '',
  annotTagged: '',
  locked: '',
  aesV2: '',
  permsMismatch: '',
  plainSigned: '',
};

const out = (name: string) => join(dir, name);

/**
 * 題名を、空のパスワードで開き直して読む。
 *
 * 検体は PDF 2.0（`AESV3` の文書）なので、`set_metadata` は題名を XMP の `dc:title` に書き、
 * `/Info` には書かない（SPEC-WRITER-OUTPUT-VERSION-001）。XMP のストリームは暗号化されている
 * （`EncryptMetadata` の既定は true）ので、復号できたときだけ読める。
 */
async function titleOf(path: string): Promise<string | undefined> {
  const editor = await PdfDocumentEditor.open(readFileSync(path));
  const catalog = await editor.getCatalog();
  if (catalog.kind !== 'dict') return undefined;
  const metadata = await editor.resolve(dictGet(catalog, 'Metadata') ?? { kind: 'null' });
  if (metadata.kind !== 'stream') return undefined;
  const xmp = Buffer.from(metadata.raw).toString('utf8');
  return /<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]*)<\/rdf:li>/.exec(xmp)?.[1];
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'writer-encrypted-append-'));
  const put = (n: string, bytes: Uint8Array) => {
    const p = join(dir, n);
    writeFileSync(p, bytes);
    return p;
  };
  const all = encryptedSpecimen();
  files.all = put('all.pdf', all);
  files.allStream = put('all-stream.pdf', await withXrefStreamUpdate(all));
  files.allSigned = put('all-signed.pdf', await withSignatureField(all));
  files.none = put('none.pdf', encryptedSpecimen({ p: -1324 }));
  files.assembly = put('assembly.pdf', encryptedSpecimen({ p: -300 }));
  files.annot = put('annot.pdf', encryptedSpecimen({ p: -1036 }));
  files.annotTagged = put('annot-tagged.pdf', encryptedSpecimen({ p: -1036, tagged: true }));
  files.locked = put('locked.pdf', encryptedSpecimen({ userPassword: 'secret' }));
  files.aesV2 = put('aesv2.pdf', aesV2Specimen());
  files.permsMismatch = put('perms-mismatch.pdf', withMismatchedP(all));
  const name = (value: string) => ({ kind: 'name', value }) as const;
  const int = (value: number) => ({ kind: 'integer', value }) as const;
  const ref = (n: number) => ({ kind: 'ref', objectNumber: n, generationNumber: 0 }) as const;
  const dict = (entries: Record<string, unknown>) =>
    ({ kind: 'dict', entries: new Map(Object.entries(entries)) }) as never;
  const plain = writeCos(
    [
      dict({ Type: name('Catalog'), Pages: ref(2) }),
      dict({ Type: name('Pages'), Kids: { kind: 'array', items: [ref(3)] }, Count: int(1) }),
      dict({
        Type: name('Page'),
        Parent: ref(2),
        Resources: dict({}),
        MediaBox: { kind: 'array', items: [int(0), int(0), int(612), int(792)] },
      }),
    ].map((object, i) => ({ objectNumber: i + 1, generationNumber: 0, object })) as never,
    dict({ Size: int(4), Root: ref(1) }),
    { version: '1.7' },
  );
  files.plainSigned = put('plain-signed.pdf', await withSignatureField(plain));

  const server = buildServer();
  client = new Client({ name: 'encrypted-append-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
}, 120_000);

afterAll(async () => {
  await client?.close();
});

afterEach(() => {
  delete process.env.SOURCE_DATE_EPOCH;
});

const T = 60_000;

/** 署名の検査まで届かせるための、ツールごとの必須の引数（026 の 2 つ目の Scenario） */
const REQUIRED_ARGS: Record<string, Record<string, unknown>> = {
  set_metadata: { title: 'x' },
  split_pdf: { ranges: ['1'], outputFolder: '026-split' },
  extract_pages: { pages: '1' },
  delete_pages: { pages: '1' },
  reorder_pages: { order: [1] },
  rotate_pages: { rotation: 90 },
  add_bookmarks: { bookmarks: [{ title: 'a', page: 1 }] },
  add_annotation: {
    type: 'highlight',
    page: 1,
    rect: { x1: 10, y1: 10, x2: 50, y2: 50 },
  },
  attach_file: {},
  add_watermark: { text: 'x' },
  stamp_page_numbers: {},
  fill_form: { fields: { a: 'b' } },
  flatten_form: {},
  tag_form_fields: {},
  ensure_tagged: {},
  ensure_pdfa: {},
};

describe('SPEC-WRITER-COMMON-ERRORS-022 暗号化を署名より先に確かめ、増分で書けない編集は ENCRYPTED_PDF で断る', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-022 増分で書ける暗号化文書に preserveSignatures が無ければ、呼び直しを案内する',
    async () => {
      const { isError, body } = await call('set_metadata', {
        inputPath: files.all,
        outputPath: out('022-1.pdf'),
        title: 'x',
      });
      expect(isError).toBe(true);
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.next_actions[0].action).toBe('retry_with_preserveSignatures');
      // 暗号化文書を断る ensure_pdfa を、対応ツールとして挙げない
      expect(body.next_actions[0].reason).not.toContain('ensure_pdfa');
      expect(body.next_actions[0].reason).toContain('set_metadata');
      expect(existsSync(out('022-1.pdf'))).toBe(false);
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-022 増分で書けないツールは、呼び直しを案内しない',
    async () => {
      const rotated = await call('rotate_pages', {
        inputPath: files.all,
        outputPath: out('022-2a.pdf'),
        rotation: 90,
      });
      expect(rotated.body.code).toBe('ENCRYPTED_PDF');
      expect(actionsOf(rotated.body)).not.toContain('retry_with_preserveSignatures');
      const merged = await call('merge_pdfs', {
        inputPaths: [files.all, files.all],
        outputPath: out('022-2b.pdf'),
      });
      expect(merged.body.code).toBe('ENCRYPTED_PDF');
      expect(actionsOf(merged.body)).not.toContain('retry_with_preserveSignatures');
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-022 allowBreakingSignatures では通らない',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.all,
        outputPath: out('022-3.pdf'),
        title: 'x',
        allowBreakingSignatures: true,
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
    },
    T,
  );

  it('SPEC-WRITER-COMMON-ERRORS-022 暗号化されていない署名付き文書は今までどおり SIGNED_PDF', async () => {
    const { body } = await call('set_metadata', {
      inputPath: files.plainSigned,
      outputPath: out('022-4.pdf'),
      title: 'x',
    });
    expect(body.code).toBe('SIGNED_PDF');
    expect(body.next_actions[0].action).toBe('retry_with_preserveSignatures');
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-023 ENCRYPTED_PDF は、増分で書けるかと、書けない理由を detail.encryption に書く', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-023 鍵を導けない文書',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.locked,
        outputPath: out('023-1.pdf'),
        title: 'x',
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.detail.encryption).toEqual({
        keyDerived: false,
        appendable: false,
        reason: 'KEY_NOT_DERIVED',
      });
      expect(body.hint).toMatch(/password/);
    },
    T,
  );

  it('SPEC-WRITER-COMMON-ERRORS-023 V 4・AESV2 の文書は増分で書けない', async () => {
    const { body } = await call('set_metadata', {
      inputPath: files.aesV2,
      outputPath: out('023-2.pdf'),
      title: 'x',
      preserveSignatures: true,
    });
    expect(body.code).toBe('ENCRYPTED_PDF');
    expect(body.detail.encryption).toEqual({
      keyDerived: true,
      v: 4,
      r: 4,
      p: -4,
      appendable: false,
      reason: 'UNSUPPORTED_ENCRYPTION',
    });
    expect(existsSync(out('023-2.pdf'))).toBe(false);
  });

  it(
    'SPEC-WRITER-COMMON-ERRORS-023 Perms と P が合わない文書は断る',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.permsMismatch,
        outputPath: out('023-3.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.detail.encryption.reason).toBe('PERMS_MISMATCH');
      expect(body.detail.encryption.appendable).toBe(false);
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-023 署名辞書を持つ暗号化文書は、復号の例を出さない',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.allSigned,
        outputPath: out('023-4.pdf'),
        title: 'x',
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.detail.byteRanges.found).toBe(1);
      expect(body.detail.encryption.appendable).toBe(true);
      expect(body.hint).not.toMatch(/qpdf/);
      expect(body.hint).not.toMatch(/--decrypt/);
    },
    T,
  );
});

describe('SPEC-WRITER-COMMON-ERRORS-024 P が許さない操作は ENCRYPTION_PERMISSION_DENIED で断る', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-024 内容の変更を許さない文書への set_metadata を断る',
    async () => {
      const { isError, body } = await call('set_metadata', {
        inputPath: files.none,
        outputPath: out('024-1.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(isError).toBe(true);
      expect(body.code).toBe('ENCRYPTION_PERMISSION_DENIED');
      expect(body.retryable).toBe(false);
      expect(body.detail.p).toBe(-1324);
      expect(body.detail.requiredBits).toEqual([4]);
      expect(body.detail.missingBits).toEqual([4]);
      expect(existsSync(out('024-1.pdf'))).toBe(false);
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-024 組み立てだけを許す文書には、しおりだけを足せる',
    async () => {
      const bookmarks = await call('add_bookmarks', {
        inputPath: files.assembly,
        outputPath: out('024-2a.pdf'),
        bookmarks: [{ title: 'First', page: 1 }],
        preserveSignatures: true,
      });
      expect(bookmarks.isError).toBe(false);
      expect(existsSync(out('024-2a.pdf'))).toBe(true);
      const metadata = await call('set_metadata', {
        inputPath: files.assembly,
        outputPath: out('024-2b.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(metadata.body.code).toBe('ENCRYPTION_PERMISSION_DENIED');
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-024 注釈を許す文書でも、タグ付きなら内容の変更の許可が要る',
    async () => {
      const annotation = {
        type: 'text',
        page: 1,
        rect: { x1: 10, y1: 10, x2: 30, y2: 30 },
        contents: 'note',
        preserveSignatures: true,
      };
      const untagged = await call('add_annotation', {
        ...annotation,
        inputPath: files.annot,
        outputPath: out('024-3a.pdf'),
      });
      expect(untagged.isError).toBe(false);
      const tagged = await call('add_annotation', {
        ...annotation,
        inputPath: files.annotTagged,
        outputPath: out('024-3b.pdf'),
      });
      expect(tagged.body.code).toBe('ENCRYPTION_PERMISSION_DENIED');
      expect(tagged.body.detail.missingBits).toEqual([4]);
    },
    T,
  );
});

describe('SPEC-WRITER-COMMON-ERRORS-025 ENCRYPTION_PERMISSION_DENIED は、許可を回避する手を案内しない', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-025 hint に復号の例が無い',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.none,
        outputPath: out('025-1.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(body.code).toBe('ENCRYPTION_PERMISSION_DENIED');
      expect(body.hint).not.toMatch(/qpdf/);
      expect(body.hint).not.toMatch(/--decrypt/);
      expect(body.hint).toMatch(/pdf-reader-mcp/);
      expect(actionsOf(body)).not.toContain('retry_with_allowBreakingSignatures');
    },
    T,
  );
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-006 暗号化文書への preserveSignatures の編集は、足すオブジェクトを暗号化して増分で書く', () => {
  it(
    'SPEC-WRITER-INCREMENTAL-UPDATE-006 足した文字列は平文で現れず、開き直すと読める',
    async () => {
      const { isError } = await call('set_metadata', {
        inputPath: files.all,
        outputPath: out('006-1.pdf'),
        title: 'writer95-title',
        preserveSignatures: true,
      });
      expect(isError).toBe(false);
      const input = readFileSync(files.all);
      const output = readFileSync(out('006-1.pdf'));
      expect(output.length).toBeGreaterThan(input.length);
      expect(output.subarray(0, input.length).equals(input)).toBe(true);
      expect(output.subarray(input.length).includes('writer95-title')).toBe(false);
      expect(await titleOf(out('006-1.pdf'))).toBe('writer95-title');
    },
    T,
  );

  it(
    'SPEC-WRITER-INCREMENTAL-UPDATE-006 相互参照ストリームの文書には、相互参照ストリームで足す',
    async () => {
      const { isError } = await call('set_metadata', {
        inputPath: files.allStream,
        outputPath: out('006-2.pdf'),
        title: 'x',
        preserveSignatures: true,
      });
      expect(isError).toBe(false);
      const before = await PdfDocumentEditor.open(readFileSync(files.allStream));
      const after = await PdfDocumentEditor.open(readFileSync(out('006-2.pdf')));
      const type = dictGet(after.base.trailer, 'Type');
      expect(type).toEqual({ kind: 'name', value: 'XRef' });
      const firstId = (editor: PdfDocumentEditor) => {
        const id = dictGet(editor.base.trailer, 'ID');
        const first = id?.kind === 'array' ? id.items[0] : undefined;
        return first?.kind === 'string' ? Buffer.from(first.bytes).toString('hex') : undefined;
      };
      expect(firstId(after)).toBeDefined();
      expect(firstId(after)).toBe(firstId(before));
    },
    T,
  );

  it(
    'SPEC-WRITER-INCREMENTAL-UPDATE-006 署名辞書を持つ暗号化文書の配列の配置は変わらない',
    async () => {
      const { isError, body } = await call('add_bookmarks', {
        inputPath: files.allSigned,
        outputPath: out('006-3.pdf'),
        bookmarks: [{ title: 'First', page: 1 }],
        preserveSignatures: true,
      });
      expect(isError).toBe(false);
      expect(body.warnings ?? []).toEqual([]);
      const input = readFileSync(files.allSigned);
      const output = readFileSync(out('006-3.pdf'));
      const match = /\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\]/.exec(input.toString('latin1'));
      expect(match).not.toBeNull();
      const [a, b, c, d] = (match as RegExpExecArray).slice(1).map(Number) as [
        number,
        number,
        number,
        number,
      ];
      expect(c + d).toBe(input.length);
      expect(output.subarray(a, a + b).equals(input.subarray(a, a + b))).toBe(true);
      expect(output.subarray(c, c + d).equals(input.subarray(c, c + d))).toBe(true);
    },
    T,
  );

  it(
    'SPEC-WRITER-INCREMENTAL-UPDATE-006 ensure_pdfa は暗号化文書を断る',
    async () => {
      const { body } = await call('ensure_pdfa', {
        inputPath: files.allSigned,
        outputPath: out('006-4.pdf'),
        preserveSignatures: true,
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(existsSync(out('006-4.pdf'))).toBe(false);
    },
    T,
  );
});

describe('SPEC-WRITER-INCREMENTAL-UPDATE-007 暗号化した増分の IV は実行ごとの乱数にする', () => {
  it(
    'SPEC-WRITER-INCREMENTAL-UPDATE-007 同じ引数で 2 回書くと、足した部分のバイト列が違う',
    async () => {
      process.env.SOURCE_DATE_EPOCH = '1700000000';
      for (const name of ['007-1a.pdf', '007-1b.pdf']) {
        const { isError } = await call('set_metadata', {
          inputPath: files.all,
          outputPath: out(name),
          title: 'same-title',
          preserveSignatures: true,
        });
        expect(isError).toBe(false);
      }
      const input = readFileSync(files.all);
      const first = readFileSync(out('007-1a.pdf'));
      const second = readFileSync(out('007-1b.pdf'));
      expect(first.subarray(0, input.length).equals(input)).toBe(true);
      expect(second.subarray(0, input.length).equals(input)).toBe(true);
      expect(first.subarray(input.length).equals(second.subarray(input.length))).toBe(false);
      expect(await titleOf(out('007-1a.pdf'))).toBe('same-title');
      expect(await titleOf(out('007-1b.pdf'))).toBe('same-title');
    },
    T,
  );

  it('SPEC-WRITER-INCREMENTAL-UPDATE-007 暗号化されていない文書の増分は再現する', async () => {
    process.env.SOURCE_DATE_EPOCH = '1700000000';
    for (const name of ['007-2a.pdf', '007-2b.pdf']) {
      const { isError } = await call('set_metadata', {
        inputPath: files.plainSigned,
        outputPath: out(name),
        title: 'same-title',
        preserveSignatures: true,
      });
      expect(isError).toBe(false);
    }
    expect(readFileSync(out('007-2a.pdf')).equals(readFileSync(out('007-2b.pdf')))).toBe(true);
  });
});

describe('SPEC-WRITER-COMMON-ERRORS-026 preserveSignatures を引数に持たないツールは、その呼び直しを案内しない', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-026 rotate_pages の SIGNED_PDF に preserveSignatures の呼び直しが無い',
    async () => {
      const { body } = await call('rotate_pages', {
        inputPath: files.plainSigned,
        outputPath: out('026-1.pdf'),
        rotation: 90,
      });
      expect(body.code).toBe('SIGNED_PDF');
      expect(actionsOf(body)).toEqual(['retry_with_allowBreakingSignatures']);
      expect(body.hint).toContain('set_metadata');
      expect(body.hint).toContain('preserveSignatures');
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-026 案内に書く引数は、そのツールの inputSchema にある',
    async () => {
      const { tools } = await client.listTools();
      const editing = tools.filter((t) => {
        const props = (t.inputSchema.properties ?? {}) as Record<string, unknown>;
        return 'inputPath' in props && 'allowBreakingSignatures' in props;
      });
      expect(editing.map((t) => t.name).sort()).toEqual(Object.keys(REQUIRED_ARGS).sort());
      const withFlag: string[] = [];
      for (const tool of editing) {
        const props = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
        // 必須の引数が足りない呼び出しは INVALID_ARGUMENT になるので、SIGNED_PDF まで届いたツールだけを見る
        const { body } = await call(tool.name, {
          inputPath: files.plainSigned,
          ...(tool.name === 'split_pdf' ? {} : { outputPath: out(`026-2-${tool.name}.pdf`) }),
          ...(tool.name === 'attach_file' ? { attachmentPath: files.plainSigned } : {}),
          ...REQUIRED_ARGS[tool.name],
        });
        expect(body?.code, tool.name).toBe('SIGNED_PDF');
        for (const action of body.next_actions ?? []) {
          for (const key of Object.keys(action.example ?? {})) {
            expect(Object.keys(props), `${tool.name}: ${action.action}`).toContain(key);
          }
        }
        if ('preserveSignatures' in props) withFlag.push(tool.name);
      }
      expect(withFlag.length).toBeGreaterThan(0);
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-026 set_metadata の SIGNED_PDF は今までどおり',
    async () => {
      const { body } = await call('set_metadata', {
        inputPath: files.plainSigned,
        outputPath: out('026-3.pdf'),
        title: 'x',
      });
      expect(body.code).toBe('SIGNED_PDF');
      expect(actionsOf(body)).toEqual([
        'retry_with_preserveSignatures',
        'retry_with_allowBreakingSignatures',
      ]);
    },
    T,
  );
});

describe('SPEC-WRITER-COMMON-ERRORS-027 P が変更を許さない暗号化文書に、復号の例を書かない', () => {
  it(
    'SPEC-WRITER-COMMON-ERRORS-027 ビット 4 が 0 の文書に rotate_pages を呼ぶ',
    async () => {
      const { body } = await call('rotate_pages', {
        inputPath: files.none,
        outputPath: out('027-1.pdf'),
        rotation: 90,
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.hint).not.toContain('qpdf');
      expect(body.hint).not.toContain('--decrypt');
      expect(body.hint).toContain('pdf-reader-mcp');
    },
    T,
  );

  it(
    'SPEC-WRITER-COMMON-ERRORS-027 ビット 4 が 1 の文書は今までどおり',
    async () => {
      const { body } = await call('rotate_pages', {
        inputPath: files.all,
        outputPath: out('027-2.pdf'),
        rotation: 90,
      });
      expect(body.code).toBe('ENCRYPTED_PDF');
      expect(body.hint).toContain('qpdf --decrypt');
    },
    T,
  );
});
