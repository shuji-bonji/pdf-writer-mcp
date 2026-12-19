/**
 * pdf-agent-stack#65・#66: ホストは instructions とツールの説明文を先頭 2,033 文字で切ることがある
 * （Grok Build 1.0.104 の実測）。守らせたい規則がその範囲に入っていること、説明文が
 * ほかのツールの名前や用途でない語で検索に引っかからないことを、initialize と tools/list の
 * 実応答で固定する。
 */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import { locationsNotice } from '../src/services/locations.js';

const HOST_LIMIT = 2033;

let own: string;
let tools: { name: string; description?: string }[];

beforeAll(async () => {
  const server = buildServer();
  const client = new Client({ name: 'host-limit-test', version: '0' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(s), client.connect(c)]);
  own = (client.getInstructions() ?? '').slice(locationsNotice().length);
  tools = (await client.listTools()).tools;
  await client.close();
});

describe('先頭 2,033 文字に入れる文', () => {
  it('設定があるとき、instructions 全体が 2,033 文字に収まる', () => {
    expect(own.length).toBeLessThanOrEqual(HOST_LIMIT);
  });

  it('未設定の案内を前に置いても、規則は先頭 2,033 文字に入る', () => {
    const notice = locationsNotice({
      inputDirs: [],
      ignored: [],
      configPath: '/home/someone/.config/pdf-agent-stack/config.json',
      legacy: [],
    });
    const head = (notice + own).slice(0, HOST_LIMIT);
    for (const phrase of [
      'cannot make a file conform',
      'DECLARATION, not conformance',
      'pdf-verify-mcp validate_conformance',
      'If you cannot measure it, do not write the declaration',
      'Always pass outputFile',
      'OUTSIDE_LOCATIONS',
      'branch on code',
      'No signing',
      'does not repair fonts',
      '"pdfa-4f", not "pdfa-4"',
      'PDF/UA-2 can stand with PDF/A-4',
    ]) {
      expect(head, phrase).toContain(phrase);
    }
  });

  it('どのツールの説明文も 2,033 文字に収まる', () => {
    for (const tool of tools) {
      expect((tool.description ?? '').length, tool.name).toBeLessThanOrEqual(HOST_LIMIT);
    }
  });

  it('ensure_pdfa は validate_conformance の名前を説明文に書かない（成功の warnings が名指す）', () => {
    const description = tools.find((t) => t.name === 'ensure_pdfa')?.description ?? '';
    expect(description).not.toContain('validate_conformance');
  });

  it('attach_file は法令の名前を説明文に書かない（README に移した）', () => {
    const description = tools.find((t) => t.name === 'attach_file')?.description ?? '';
    expect(description).not.toContain('電子帳簿保存法');
    expect(description).not.toContain('Enforcement Regulation');
  });

  it('ページ複製の 5 ツールは、ほかのツールの名前を並べない（警告が戻し方を書く）', () => {
    for (const name of [
      'merge_pdfs',
      'split_pdf',
      'extract_pages',
      'delete_pages',
      'reorder_pages',
    ]) {
      const description = tools.find((t) => t.name === name)?.description ?? '';
      for (const other of ['attach_file', 'ensure_tagged', 'add_bookmarks', 'set_metadata']) {
        expect(description, `${name} → ${other}`).not.toContain(other);
      }
    }
  });
});
