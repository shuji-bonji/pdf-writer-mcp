/**
 * フォームの引数の誤り（SPEC-WRITER-COMMON-ERRORS-008。#51）。
 *
 * 0.35.1 までは、fill_form に無いフィールド名・合わない型・無い選択肢・値を入れられない種類を
 * 渡すと `INTERNAL_ERROR`（`retryable: false`）が返った。文は使える名前を挙げているのに、
 * `code` で分岐する受け側は再試行をやめた（公開版 0.35.1 を stdio で起動して 5 件とも確かめた）。
 *
 * ツールは McpServer に登録した実物を InMemoryTransport 越しに呼び、本文を契約として見る。
 */
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PDFArray, PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';

// biome-ignore lint/suspicious/noExplicitAny: エラーの本文を項目ごとに見る
type Body = any;

let client: Client;
let form = '';
let formWithSignature = '';
let n = 0;

async function buildForm(withSignature: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const f = doc.getForm();
  const name = f.createTextField('user.name');
  name.setText('Taro');
  name.addToPage(page, { x: 50, y: 200, width: 200, height: 24, font });
  f.createCheckBox('agree').addToPage(page, { x: 50, y: 150, width: 16, height: 16 });
  const plan = f.createDropdown('plan');
  plan.setOptions(['Basic', 'Pro']);
  plan.select('Basic');
  plan.addToPage(page, { x: 50, y: 100, width: 120, height: 24, font });
  const color = f.createRadioGroup('color');
  color.addOptionToPage('red', page, { x: 50, y: 60, width: 16, height: 16 });
  color.addOptionToPage('blue', page, { x: 80, y: 60, width: 16, height: 16 });
  if (withSignature) {
    // 値の無い署名フィールド（/FT /Sig）。pdf-lib に作る API が無いので辞書で足す
    const sig = doc.context.obj({
      FT: 'Sig',
      T: PDFHexString.fromText('sig1'),
      Type: 'Annot',
      Subtype: 'Widget',
      Rect: [0, 0, 0, 0],
      F: 132,
      P: page.ref,
    });
    const ref = doc.context.register(sig);
    f.acroForm.dict.lookup(PDFName.of('Fields'), PDFArray).push(ref);
    page.node.lookup(PDFName.of('Annots'), PDFArray).push(ref);
  }
  return doc.save({ useObjectStreams: false });
}

async function fill(inputPath: string, fields: Record<string, unknown>) {
  const outputFile = `form-argument-errors-${process.pid}-${n++}.pdf`;
  const res = (await client.callTool({
    name: 'fill_form',
    arguments: { inputPath, fields, outputFile, overwrite: true },
  })) as { isError?: boolean; content: { type: string; text: string }[] };
  let body: Body;
  try {
    body = JSON.parse(res.content[0].text);
  } catch {
    body = undefined;
  }
  return {
    isError: res.isError === true,
    text: res.content[0].text,
    body,
    wrote: existsSync(join(process.env.PDF_OUTPUT_DIR as string, outputFile)),
  };
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'form-argument-errors-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pwm-form-args-'));
  form = join(dir, 'form.pdf');
  formWithSignature = join(dir, 'form-sig.pdf');
  await writeFile(form, await buildForm(false));
  await writeFile(formWithSignature, await buildForm(true));
});

describe('SPEC-WRITER-COMMON-ERRORS-008 フォームの引数の誤りは INVALID_ARGUMENT にし、使える名前と選択肢を detail に書く', () => {
  it('対照: 正しい名前と値なら書ける', async () => {
    const res = await fill(form, {
      'user.name': 'Hanako',
      agree: true,
      plan: 'Pro',
      color: 'blue',
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.wrote).toBe(true);
  });

  it('SPEC-WRITER-COMMON-ERRORS-008 fill_form に無いフィールド名を渡すと、使える名前を detail に書く', async () => {
    const res = await fill(form, { __probe__: 'x' });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('INVALID_ARGUMENT');
    expect(res.body.retryable).toBe(true);
    expect(res.body.detail).toEqual({
      reason: 'UNKNOWN_FIELD',
      field: '__probe__',
      availableFields: [
        { name: 'user.name', kind: 'text' },
        { name: 'agree', kind: 'checkbox' },
        { name: 'plan', kind: 'dropdown' },
        { name: 'color', kind: 'radio' },
      ],
      count: 4,
    });
    // 文は 0.35.1 のまま
    expect(res.body.error).toBe(
      'Form field "__probe__" not found. Available fields: user.name (text), agree (checkbox), plan (dropdown), color (radio)',
    );
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-008 種類に合わない値は VALUE_TYPE_MISMATCH', async () => {
    const res = await fill(form, { agree: 'maybe' });
    expect(res.body.code).toBe('INVALID_ARGUMENT');
    expect(res.body.detail).toEqual({ reason: 'VALUE_TYPE_MISMATCH', field: 'agree' });
    expect(res.wrote).toBe(false);
  });

  it('SPEC-WRITER-COMMON-ERRORS-008 選択肢に無い値は、選択肢を detail に書く', async () => {
    const res = await fill(form, { plan: '__none__' });
    expect(res.body.code).toBe('INVALID_ARGUMENT');
    expect(res.body.detail).toEqual({
      reason: 'UNKNOWN_OPTION',
      field: 'plan',
      availableOptions: ['Basic', 'Pro'],
      count: 2,
    });
    expect(res.wrote).toBe(false);

    // ラジオボタンも同じ形
    const radio = await fill(form, { color: 'green' });
    expect(radio.body.code).toBe('INVALID_ARGUMENT');
    expect(radio.body.detail).toEqual({
      reason: 'UNKNOWN_OPTION',
      field: 'color',
      availableOptions: ['red', 'blue'],
      count: 2,
    });
  });

  it('SPEC-WRITER-COMMON-ERRORS-008 署名フィールドに値を渡すと FIELD_NOT_FILLABLE', async () => {
    const res = await fill(formWithSignature, { sig1: 'x' });
    expect(res.body.code).toBe('INVALID_ARGUMENT');
    expect(res.body.retryable).toBe(true);
    expect(res.body.detail).toEqual({ reason: 'FIELD_NOT_FILLABLE', field: 'sig1' });
    expect(res.body.error).toContain('is a signature field and cannot be filled by fill_form');
    expect(res.wrote).toBe(false);
  });
});
