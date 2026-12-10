/**
 * ファイル全体を書き直す編集が、出力の相互参照の形をどう決めるか。
 *
 * 0.33.0 までは、最後の相互参照節がテーブルで圧縮オブジェクトを持つ入力（ハイブリッド参照。
 * ISO 32000-2 §7.5.8.4）を、「相互参照テーブル + オブジェクトストリーム」という書けない組で
 * 書こうとして、`INVALID_PDF` になっていた（#54）。
 *
 * 検体は `helpers/xref-forms.ts` が組む。出力の形はバイト列から読み、ページ数と Info は
 * pdf-lib で読む。文字は描画しないので、フォントは要らない。
 */

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleAttachFile, handleRotatePages, handleSetMetadata } from '../src/tools/handlers.js';
import {
  hybridReferencePdf,
  readXrefForm,
  tableUpdateOverXrefStreamPdf,
  xrefStreamPdf,
  xrefTablePdf,
} from './helpers/xref-forms.js';

let dir: string;
let payload: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'writer-xref-form-'));
  payload = join(dir, 'payload.txt');
  writeFileSync(payload, 'payload');
});

function specimen(name: string, bytes: Uint8Array): string {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
}

describe('検体が狙った形をしている', () => {
  it('ハイブリッド参照の検体は、最後の節がテーブルで、XRefStm と ObjStm を持ち、pdf-lib で 1 ページと読める', async () => {
    const bytes = hybridReferencePdf();
    expect(readXrefForm(bytes)).toEqual({
      header: '%PDF-1.4',
      lastSection: 'table',
      hasXrefStream: true,
      objectStreams: 1,
      hasXRefStm: true,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('before');
  });

  it('テーブルの節を追記した検体は、最後の節がテーブルで、XRefStm が無く、ObjStm を持つ', async () => {
    const form = readXrefForm(await tableUpdateOverXrefStreamPdf());
    expect(form.lastSection).toBe('table');
    expect(form.hasXRefStm).toBe(false);
    expect(form.hasXrefStream).toBe(true);
    expect(form.objectStreams).toBeGreaterThan(0);
  });
});

describe('SPEC-WRITER-REWRITE-XREF-FORM-001 全体を書き直す編集は、入力の最後の相互参照節の形で書く', () => {
  it('SPEC-WRITER-REWRITE-XREF-FORM-001 相互参照ストリームとオブジェクトストリームの入力は、同じ形で書く', async () => {
    const inputPath = specimen('stream.pdf', await xrefStreamPdf());
    const outputPath = join(dir, 'stream-out.pdf');
    await handleSetMetadata({ inputPath, title: 'T', outputPath });

    const form = readXrefForm(readFileSync(outputPath));
    expect(form.lastSection).toBe('stream');
    expect(form.hasXrefStream).toBe(true);
    expect(form.objectStreams).toBeGreaterThan(0);
    expect(form.header).toBe(readXrefForm(readFileSync(inputPath)).header);
  });

  it('SPEC-WRITER-REWRITE-XREF-FORM-001 相互参照テーブルの入力は、相互参照テーブルで書く', async () => {
    const inputPath = specimen('table.pdf', await xrefTablePdf());
    const outputPath = join(dir, 'table-out.pdf');
    await handleSetMetadata({ inputPath, title: 'T', outputPath });

    const form = readXrefForm(readFileSync(outputPath));
    expect(form.lastSection).toBe('table');
    expect(form.hasXrefStream).toBe(false);
    expect(form.objectStreams).toBe(0);
    expect(form.header).toBe(readXrefForm(readFileSync(inputPath)).header);
  });
});

describe('SPEC-WRITER-REWRITE-XREF-FORM-002 最後の節が相互参照テーブルで圧縮オブジェクトを持つ入力は、圧縮を解いて相互参照テーブルで書く', () => {
  it('SPEC-WRITER-REWRITE-XREF-FORM-002 ハイブリッド参照の文書を書き直す', async () => {
    const inputPath = specimen('hybrid.pdf', hybridReferencePdf());
    const outputPath = join(dir, 'hybrid-out.pdf');
    await handleSetMetadata({ inputPath, title: 'T', outputPath });

    const out = readFileSync(outputPath);
    expect(readXrefForm(out)).toEqual({
      header: '%PDF-1.4',
      lastSection: 'table',
      hasXrefStream: false,
      objectStreams: 0,
      hasXRefStm: false,
    });
    // 圧縮オブジェクトだったページツリー・ページ・Info が、出力でも読める
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 200, height: 200 });
    expect(doc.getTitle()).toBe('T');
  });

  it('SPEC-WRITER-REWRITE-XREF-FORM-002 ハイブリッド参照の文書に添付する', async () => {
    const inputPath = specimen('hybrid-attach.pdf', hybridReferencePdf());
    const outputPath = join(dir, 'hybrid-attach-out.pdf');
    const result = await handleAttachFile({
      inputPath,
      attachmentPath: payload,
      name: 'data.txt',
      relationship: 'Data',
      outputPath,
    });

    expect(result.attachments).toEqual(['data.txt']);
    const out = readFileSync(outputPath);
    expect(readXrefForm(out).objectStreams).toBe(0);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });

  it('SPEC-WRITER-REWRITE-XREF-FORM-002 相互参照ストリームの文書に相互参照テーブルの節が追記された文書を書き直す', async () => {
    const inputPath = specimen('mixed.pdf', await tableUpdateOverXrefStreamPdf());
    const outputPath = join(dir, 'mixed-out.pdf');
    await handleRotatePages({ inputPath, rotation: 90, outputPath });

    const out = readFileSync(outputPath);
    const form = readXrefForm(out);
    expect(form.lastSection).toBe('table');
    expect(form.hasXrefStream).toBe(false);
    expect(form.objectStreams).toBe(0);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
  });
});
