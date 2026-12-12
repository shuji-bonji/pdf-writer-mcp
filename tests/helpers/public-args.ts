/**
 * 0.35.0 から、MCP で公開する引数は `outputFile`（出力先 PDF_OUTPUT_DIR からの相対パス）で、
 * 絶対パスの `outputPath` は内部の引数になった。MCP 越しにツールを呼ぶテストのうち、出力先の規則
 * 以外を確かめるものは、絶対パスで書いた期待値をそのまま使えるよう、ここで公開の形に直す。
 * テストの準備（locations-setup.ts）が一時ディレクトリを出力先にしている。
 */
import { tmpdir } from 'node:os';
import { relative } from 'node:path';

export function asPublic(args: Record<string, unknown>): Record<string, unknown> {
  if (typeof args.outputPath !== 'string') return args;
  const { outputPath, ...rest } = args;
  return { ...rest, outputFile: relative(tmpdir(), outputPath as string), overwrite: true };
}
