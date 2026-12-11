/**
 * テスト全体の準備: 0.34.0 から、パスを伴うツールの呼び出しには許可フォルダーの設定が要る
 * （SPEC-WRITER-ALLOWED-DIRS-005）。既存のテストが使う一時ディレクトリ・リポジトリ・
 * テスト用フォントの場所を許可する。期待値は変えない。
 * 手元の設定ファイル（~/.config/pdf-agent-stack/config.json）は読まない。
 */
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

const dirs = [tmpdir(), resolve(import.meta.dirname, '..', '..')];
if (process.env.TEST_FONT_PATH) dirs.push(dirname(resolve(process.env.TEST_FONT_PATH)));
process.env.PDF_WRITER_ALLOWED_DIRS = dirs.join(delimiter);
process.env.PDF_AGENT_STACK_CONFIG = join(tmpdir(), 'pdf-writer-test-no-such-config.json');
