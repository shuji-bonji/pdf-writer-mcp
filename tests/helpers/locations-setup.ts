/**
 * テスト全体の準備: 0.35.0 から、パスを伴うツールの呼び出しには読める場所と出力先の設定が要る
 * （SPEC-WRITER-LOCATIONS-004）。既存のテストが使う一時ディレクトリ・リポジトリ・テスト用フォントの
 * 場所を入力の置き場所に、一時ディレクトリを出力先にする。期待値は変えない。
 * 手元の設定ファイル（~/.config/pdf-agent-stack/config.json）は読まない。
 */
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

const dirs = [tmpdir(), resolve(import.meta.dirname, '..', '..')];
if (process.env.TEST_FONT_PATH) dirs.push(dirname(resolve(process.env.TEST_FONT_PATH)));
process.env.PDF_INPUT_DIRS = dirs.join(delimiter);
process.env.PDF_OUTPUT_DIR = realpathSync(tmpdir());
delete process.env.PDF_WRITER_ALLOWED_DIRS;
process.env.PDF_AGENT_STACK_CONFIG = join(tmpdir(), 'pdf-writer-test-no-such-config.json');
