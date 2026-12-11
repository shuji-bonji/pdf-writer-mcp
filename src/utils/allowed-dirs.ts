/**
 * ツールの引数で読み書きしてよいフォルダー（SPEC-WRITER-ALLOWED-DIRS-001〜005）。
 *
 * 環境変数 `PDF_WRITER_ALLOWED_DIRS`（OS のパスの区切り文字で区切る）か、設定ファイル
 * `$XDG_CONFIG_HOME/pdf-agent-stack/config.json` の `allowedDirs` に書いたフォルダーの中だけを
 * 読み書きする。0.34.0 から**設定は必須**で、どちらにも無ければ、パスを伴う呼び出しをすべて断る。
 *
 * パスの引数は、シンボリックリンクを解いた実際のパスが、許可したフォルダー（これも実際のパス）と
 * 同じか、その下にあるときだけ通す。まだ無いパスは、存在する最も近い親の実際のパスに残りをつないで
 * 確かめる。読む・書く・フォルダーを作るより前に確かめる。
 *
 * 環境変数 `PDF_WRITER_FONT` のパスは確かめない。サーバーを起動した人が書いた値で、LLM が渡す
 * 引数とは扱いを分ける（s1000d-stack の `S1000D_ALLOWED_DIRS` と同じ考え方）。
 *
 * 対象外: 確かめてから読み書きするまでの間にリンクの先を差し替えること（同じマシンで別のプロセスを
 * 動かせる相手）。
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PdfWriterError } from '../errors.js';

export const ALLOWED_DIRS_ENV = 'PDF_WRITER_ALLOWED_DIRS';
/** 設定ファイルの場所を変える環境変数（pdf-reader-mcp と共通） */
export const CONFIG_PATH_ENV = 'PDF_AGENT_STACK_CONFIG';

/** パスを受け取る引数の名前。`tools/list` の inputSchema と突き合わせる（tests/allowed-dirs.test.ts） */
export const PATH_ARGUMENTS = [
  'inputPath',
  'inputPaths',
  'outputPath',
  'outputDir',
  'attachmentPath',
  'fontPath',
] as const;

export interface AllowedDirs {
  /** 設定があるか。無ければ、パスを伴う呼び出しはすべて断る */
  configured: boolean;
  /** 使える項目（実際のパス） */
  dirs: string[];
  /** 使えない項目（相対パス・存在しない・フォルダーでない）。書かれたまま */
  ignored: string[];
  source?: 'env' | 'config';
  /** 見に行った設定ファイル */
  configPath: string;
  /** 設定ファイルを読めなかった理由（JSON の誤りなど） */
  configError?: string;
}

/** 設定ファイルの場所 */
export function configFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env[CONFIG_PATH_ENV]?.trim();
  if (explicit) return expandHome(explicit);
  const base = env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config');
  return join(base, 'pdf-agent-stack', 'config.json');
}

function expandHome(p: string): string {
  if (p === '~') return homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return join(homedir(), p.slice(2));
  return p;
}

/** ホストが置き換えなかった `${VAR}` がそのまま渡ってきたか */
function isUnexpanded(v: string): boolean {
  return /^\$\{[^}]*\}$|^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v.trim());
}

/** 環境変数 → 設定ファイルの順に読む。呼ぶたびに読み直す（設定ファイルを直せば再起動なしで効く） */
export function resolveAllowedDirs(env: NodeJS.ProcessEnv = process.env): AllowedDirs {
  const configPath = configFilePath(env);
  let items: string[] | undefined;
  let source: AllowedDirs['source'];
  let configError: string | undefined;

  const raw = env[ALLOWED_DIRS_ENV];
  if (raw !== undefined && raw.trim() !== '' && !isUnexpanded(raw)) {
    items = raw.split(delimiter).filter((s) => s.trim() !== '');
    source = 'env';
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const v = (parsed as { allowedDirs?: unknown }).allowedDirs;
        if (typeof v === 'string') items = [v];
        else if (Array.isArray(v)) items = v.filter((x): x is string => typeof x === 'string');
        if (items !== undefined) source = 'config';
      } else {
        configError = 'the config file is not a JSON object';
      }
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code !== 'ENOENT') configError = err.message;
    }
  }

  if (items === undefined)
    return { configured: false, dirs: [], ignored: [], configPath, configError };

  const dirs: string[] = [];
  const ignored: string[] = [];
  for (const item of items) {
    const d = expandHome(item.trim());
    try {
      if (!isAbsolute(d) || !statSync(d).isDirectory()) {
        ignored.push(item);
        continue;
      }
      const real = realpathSync(d);
      if (!dirs.includes(real)) dirs.push(real);
    } catch {
      ignored.push(item);
    }
  }
  return { configured: true, dirs, ignored, source, configPath, configError };
}

/**
 * パスの実際の場所。存在しなければ、存在する最も近い親の実際のパスに残りをつなぐ。
 * 比べるためだけの値で、応答には書かない（リンクの先をもらさないため）
 */
function realLocation(p: string): string {
  let current = resolve(p);
  const rest: string[] = [];
  for (;;) {
    if (existsSync(current)) {
      try {
        return join(realpathSync(current), ...rest);
      } catch {
        return join(current, ...rest);
      }
    }
    const parent = dirname(current);
    if (parent === current) return join(current, ...rest);
    rest.unshift(basename(current));
    current = parent;
  }
}

function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** パスが許可したフォルダーの中か。設定が無ければ常に false */
export function isPathAllowed(p: string, allowed: AllowedDirs): boolean {
  if (!allowed.configured) return false;
  const real = realLocation(p);
  return allowed.dirs.some((d) => isWithin(real, d));
}

/** 断るときの例外（SPEC-WRITER-ALLOWED-DIRS-003・005） */
function refusal(argument: string, path: string, allowed: AllowedDirs): PdfWriterError {
  const how =
    `Set ${ALLOWED_DIRS_ENV} (absolute folders separated by "${delimiter}") when starting the server, ` +
    `or write {"allowedDirs": ["/absolute/folder"]} to ${allowed.configPath} ` +
    '(use the config file when the server is installed as a plugin).';
  if (!allowed.configured) {
    return new PdfWriterError(
      `${argument} "${path}" was refused: no folder is allowed for this server to read or write.`,
      'INVALID_ARGUMENT',
      {
        hint:
          'Since 0.34.0 this server reads and writes files only inside folders the user allows, and none is set. ' +
          `${how} Ask the user to do this; do not look for another path. ` +
          'Omitting outputPath on the create tools still returns the PDF as base64.',
        detail: {
          reason: 'ALLOWED_DIRS_NOT_SET',
          argument,
          path,
          allowedDirs: [],
          configPath: allowed.configPath,
        },
      },
    );
  }
  return new PdfWriterError(
    `${argument} "${path}" is outside the folders this server may read or write.`,
    'INVALID_ARGUMENT',
    {
      hint:
        `This server only reads and writes files inside the folders listed in ${ALLOWED_DIRS_ENV} ` +
        `(or "allowedDirs" in ${allowed.configPath}). Use a path inside one of them, or ask the user to add the folder; ` +
        'do not look for another path to get around it.',
      detail: {
        reason: 'OUTSIDE_ALLOWED_DIRS',
        argument,
        path,
        allowedDirs: allowed.dirs,
      },
    },
  );
}

/**
 * ツールの生の引数から、パスの引数をすべて確かめる。外なら PdfWriterError を投げる。
 * 絶対パスでない値・文字列でない値は、ここでは見ない（Zod の検査が断る）。
 */
export function assertArgsAllowed(
  args: unknown,
  allowed: AllowedDirs = resolveAllowedDirs(),
): void {
  if (!args || typeof args !== 'object') return;
  const record = args as Record<string, unknown>;
  for (const name of PATH_ARGUMENTS) {
    const value = record[name];
    const list = Array.isArray(value)
      ? value.map((v, i) => [`${name}/${i}`, v] as const)
      : [[name, value] as const];
    for (const [argument, v] of list) {
      if (typeof v !== 'string' || !isAbsolute(v)) continue;
      if (!isPathAllowed(v, allowed)) throw refusal(argument, v, allowed);
    }
  }
}

/** 起動時に標準エラーへ書く文（設定が無いときは、目立つ形で） */
export function allowedDirsStartupNote(allowed: AllowedDirs = resolveAllowedDirs()): string {
  if (!allowed.configured) {
    return [
      '',
      '================================================================',
      `!! ${ALLOWED_DIRS_ENV} is not set, and the config file has no "allowedDirs".`,
      '!! Every tool call that reads or writes a file will be REFUSED.',
      `!! Set ${ALLOWED_DIRS_ENV}=/absolute/folder${delimiter}/another/folder in the server's env,`,
      `!! or write {"allowedDirs": ["/absolute/folder"]} to ${allowed.configPath}`,
      '!! (plugin installs: use the config file).',
      ...(allowed.configError
        ? [`!! The config file could not be read: ${allowed.configError}`]
        : []),
      '================================================================',
      '',
    ].join('\n');
  }
  const where =
    allowed.source === 'config' ? `"allowedDirs" in ${allowed.configPath}` : ALLOWED_DIRS_ENV;
  const ignored =
    allowed.ignored.length > 0
      ? ` Ignored (not an absolute path to an existing folder): ${allowed.ignored.join(', ')}.`
      : '';
  return allowed.dirs.length > 0
    ? `Files are read and written only inside (${where}): ${allowed.dirs.join(', ')}.${ignored}`
    : `!! ${where} has no usable folder: every tool call that reads or writes a file will be refused.${ignored}`;
}
