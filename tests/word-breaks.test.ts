/**
 * 行の末尾の語の区切り（#50・spec PR #75）
 *
 *   SPEC-WRITER-WORD-BREAKS-001: 空白の位置で折り返したら、空白を前の行の末尾に残す
 *   SPEC-WRITER-WORD-BREAKS-002: 入力の改行で分けた行は、前の行の末尾に U+0020 を足す
 *
 * 根拠は ISO 32000-2 §14.8.2.6.2（語の区切りが表示文字列の末尾に当たる場合も、
 * 語を分ける文字が文字の並びに在ること。shall）。
 * 表示文字列は標準フォント（WinAnsi）の `<HEX> Tj` を復号して読む（フォント無しで走る）。
 */

import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { wrapText } from '../src/services/layout.js';
import { handleCreateTextPdf } from '../src/tools/handlers.js';

/** 内容ストリームを展開し、`<HEX> Tj` の表示文字列を出てきた順に返す */
function shownStrings(pdf: Buffer): string[] {
  const out: string[] = [];
  let pos = 0;
  for (;;) {
    const s = pdf.indexOf('stream', pos, 'latin1');
    if (s === -1) break;
    let start = s + 'stream'.length;
    if (pdf[start] === 0x0d) start++;
    if (pdf[start] === 0x0a) start++;
    const e = pdf.indexOf('endstream', start, 'latin1');
    if (e === -1) break;
    const raw = pdf.subarray(start, e);
    let text: string;
    try {
      text = zlib.inflateSync(raw).toString('latin1');
    } catch {
      text = raw.toString('latin1');
    }
    for (const m of text.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) {
      let str = '';
      for (let i = 0; i + 1 < m[1].length; i += 2) {
        str += String.fromCharCode(Number.parseInt(m[1].slice(i, i + 2), 16));
      }
      out.push(str);
    }
    pos = e + 'endstream'.length;
  }
  return out;
}

async function shown(text: string, extra: Record<string, unknown> = {}): Promise<string[]> {
  const res = await handleCreateTextPdf({ text, tagged: true, title: 'T', lang: 'en', ...extra });
  return shownStrings(Buffer.from(res.base64 as string, 'base64'));
}

describe('SPEC-WRITER-WORD-BREAKS-001 折り返した位置の空白を文字の並びに残す', () => {
  it('SPEC-WRITER-WORD-BREAKS-001 英字の長い 1 行', async () => {
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`);
    const lines = (await shown(words.join(' '), { fontSize: 24 })).filter((s) =>
      s.includes('word'),
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines.slice(0, -1)) expect(line.endsWith(' ')).toBe(true);
    expect(lines[lines.length - 1].endsWith(' ')).toBe(false);
    // つなげると元の文に戻る（区切りが 1 つずつ在る）
    expect(lines.join('')).toBe(words.join(' '));
  });

  it('SPEC-WRITER-WORD-BREAKS-001 空白の無い位置（日本語の文の途中）では空白を足さない', () => {
    // 1 文字 10pt の測り方で、30 文字の和文を幅 100 に折る（フォントに依らない折り返しの規則の確認）
    const metrics = { widthOfTextAtSize: (t: string) => [...t].length * 10 };
    const lines = wrapText('株式会社'.repeat(8), metrics, 12, 100);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line).not.toMatch(/\s/);
    expect(lines.join('')).toBe('株式会社'.repeat(8));
  });

  it('SPEC-WRITER-WORD-BREAKS-001 長すぎる語の強制分割では空白を足さない', () => {
    const metrics = { widthOfTextAtSize: (t: string) => t.length * 10 };
    const lines = wrapText('a'.repeat(35), metrics, 12, 100);
    expect(lines).toEqual(['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
  });
});

describe('SPEC-WRITER-WORD-BREAKS-002 入力の改行で分けた行のあいだに空白を置く', () => {
  it('SPEC-WRITER-WORD-BREAKS-002 3 行の入力', async () => {
    const lines = await shown('Line one ends here\nSecond line starts\nThird line');
    const body = lines.filter((s) => /Line one|Second|Third/.test(s));
    expect(body).toEqual(['Line one ends here ', 'Second line starts ', 'Third line']);
  });

  it('SPEC-WRITER-WORD-BREAKS-002 段落の最後の行には足さない（空行で分けた段落）', async () => {
    const lines = await shown('First para\n\nSecond para');
    expect(lines.filter((s) => s.includes('para'))).toEqual(['First para', 'Second para']);
  });
});
