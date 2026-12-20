/**
 * 基準を超える入力を、1 回の呼び出しに限り承諾して編集する（SPEC-WRITER-COMMON-ERRORS-019〜021。
 * pdf-agent-stack#74）。
 *
 * 承諾（引数 `allowLargeFile`）と、承諾のうえで編集した入力の大きさは、ツールの呼び出しごとの
 * 入れ物に置く。`server.ts` が呼び出しを入れ物で包み、大きさを比べる側（`edit-open.ts` の
 * `checkInputSize`）が読み書きし、`server.ts` が応答に `largeFile` を書く。
 * 🔴 承諾はサーバーに覚えさせない。入れ物は呼び出しが終われば捨てる。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** 基準を超える入力を、引数の承諾で編集したこと（応答の最上位の `largeFile`） */
export interface LargeFileConsent {
  sizeBytes: number;
  limitBytes: number;
  ceilingBytes: number;
  consent: 'argument';
}

interface CallScope {
  allowLargeFile: boolean;
  largeFile?: LargeFileConsent;
}

const scopes = new AsyncLocalStorage<CallScope>();

/** `run` の間、引数の承諾を見られるようにする。 */
export function withLargeFileScope<T>(allowLargeFile: boolean, run: () => Promise<T>) {
  const scope: CallScope = { allowLargeFile };
  return scopes.run(scope, async () => ({ result: await run(), largeFile: scope.largeFile }));
}

/** いまの呼び出しが `allowLargeFile: true` か。呼び出しの外では false。 */
export function largeFileAllowed(): boolean {
  return scopes.getStore()?.allowLargeFile === true;
}

/**
 * 承諾のうえで編集する入力の大きさを書く。`merge_pdfs` は合計と各入力の両方を比べるので、
 * 大きいほう（合計）を残す。
 */
export function recordLargeFile(consent: LargeFileConsent): void {
  const scope = scopes.getStore();
  if (!scope) return;
  if (!scope.largeFile || scope.largeFile.sizeBytes < consent.sizeBytes) scope.largeFile = consent;
}
