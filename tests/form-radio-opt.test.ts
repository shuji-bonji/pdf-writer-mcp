/**
 * ラジオの `/Opt` を祖先のフィールドから継ぐ（ISO 32000-2 §12.7.5.2.3 Table 230 の
 * 「inheritable」、pdf-reader-mcp#130）。選択フィールドの `/Opt`（Table 234）は継がない。
 * SPEC-WRITER-FORM-OPTIONS-001
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { listFields } from '../src/services/acroform-read.js';
import { fillForm } from '../src/services/edit-form.js';
import { openForEdit } from '../src/services/edit-open.js';

/** オブジェクト番号 → 本文 から、相互参照テーブル付きの PDF を組む */
function buildPdf(objects: Record<number, string>): Buffer {
  const parts: string[] = ['%PDF-1.7\n'];
  const offsets: Record<number, number> = {};
  let length = parts[0].length;
  const numbers = Object.keys(objects)
    .map(Number)
    .sort((a, b) => a - b);
  for (const n of numbers) {
    offsets[n] = length;
    const body = `${n} 0 obj\n${objects[n]}\nendobj\n`;
    parts.push(body);
    length += Buffer.byteLength(body, 'latin1');
  }
  const size = Math.max(...numbers) + 1;
  const rows = ['0000000000 65535 f \n'];
  for (let n = 1; n < size; n++) {
    rows.push(
      offsets[n] === undefined
        ? '0000000000 65535 f \n'
        : `${String(offsets[n]).padStart(10, '0')} 00000 n \n`,
    );
  }
  parts.push(
    `xref\n0 ${size}\n${rows.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
  );
  return Buffer.from(parts.join(''), 'latin1');
}

const PAGE = '/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >>';
const AP = (on: string) => `/AP << /N << /${on} 20 0 R /Off 20 0 R >> >>`;

let dir: string;
let radioPath: string;
let choicePath: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'form-radio-opt-'));
  radioPath = join(dir, 'radio.pdf');
  choicePath = join(dir, 'choice.pdf');
  // /Opt を祖先 group だけが持つラジオ。終端フィールド color の Widget の「入」は /0・/1
  await writeFile(
    radioPath,
    buildPdf({
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: `<< ${PAGE} /Annots [7 0 R 8 0 R] >>`,
      5: '<< /T (group) /FT /Btn /Ff 32768 /Opt [(red) (blue)] /Kids [6 0 R] >>',
      6: '<< /T (color) /Parent 5 0 R /V /Off /Kids [7 0 R 8 0 R] >>',
      7: `<< /Type /Annot /Subtype /Widget /Parent 6 0 R /P 3 0 R /AS /Off ${AP('0')} /Rect [0 0 10 10] >>`,
      8: `<< /Type /Annot /Subtype /Widget /Parent 6 0 R /P 3 0 R /AS /Off ${AP('1')} /Rect [20 0 30 10] >>`,
      20: '<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Length 0 >>\nstream\n\nendstream',
    }),
  );
  // /Opt を祖先 group だけが持つ選択フィールド
  await writeFile(
    choicePath,
    buildPdf({
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: `<< ${PAGE} /Annots [6 0 R] >>`,
      5: '<< /T (group) /FT /Ch /Ff 131072 /Opt [(a) (b)] /Kids [6 0 R] >>',
      6: '<< /Type /Annot /Subtype /Widget /Parent 5 0 R /P 3 0 R /T (pick) /V (a) /Rect [0 0 10 10] >>',
    }),
  );
});

async function fieldsOf(path: string) {
  const { editor } = await openForEdit(path, {});
  return Object.fromEntries((await listFields(editor)).map((f) => [f.name, f]));
}

describe('SPEC-WRITER-FORM-OPTIONS-001 ラジオの /Opt は祖先から継ぎ、選択フィールドの /Opt は継がない', () => {
  it('SPEC-WRITER-FORM-OPTIONS-001 listFields は祖先の /Opt の書き出し値を選択肢に返す', async () => {
    const color = (await fieldsOf(radioPath))['group.color'];
    expect(color.kind).toBe('radio');
    expect(color.options).toEqual(['red', 'blue']);
  });

  it('SPEC-WRITER-FORM-OPTIONS-001 fill_form は祖先の /Opt の書き出し値を受け付け、読み戻すと同じ値', async () => {
    const output = join(dir, 'radio-out.pdf');
    const result = await fillForm({
      inputPath: radioPath,
      fields: { 'group.color': 'blue' },
      outputPath: output,
    });
    expect(result.filled).toBe(1);
    expect((await fieldsOf(output))['group.color'].value).toBe('blue');
  });

  it('SPEC-WRITER-FORM-OPTIONS-001 選択フィールドの /Opt は祖先から継がない', async () => {
    const pick = (await fieldsOf(choicePath))['group.pick'];
    expect(pick.kind).toBe('dropdown');
    expect(pick.options ?? []).toEqual([]);
  });
});
