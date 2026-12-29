/**
 * McpServer の構築（E-5）。
 * index.ts（stdio 接続）とテスト（InMemoryTransport）の両方から使う。
 */
import { McpServer } from '@modelcontextprotocol/server';
import { PACKAGE_INFO } from './config.js';
import { signedGuidanceFor, toStructuredError } from './errors.js';
import { type LargeFileConsent, withLargeFileScope } from './services/large-file.js';
import { locationsNotice } from './services/locations.js';
import { tools } from './tools/definitions.js';
import { toolHandlers } from './tools/handlers.js';
import { logger } from './utils/logger.js';

/**
 * `initialize` の応答としてクライアントへ返す説明（family 規約: PDFfamily specs/06）。
 *
 * **writer が書けるのは「宣言」であって「適合」ではない。** `ensure_pdfa` / `ensure_tagged` が
 * XMP に `pdfaid` / `pdfuaid` を書くようになった今、「PDF/A や PDF/UA を作れるサーバ」と
 * 読まれる余地がある。それは誤りで、書けるのは自称だけである（`specs/09 §4`）。
 * ツール説明にも書いてあるが、`instructions` はツールを 1 つも呼ばないうちに読まれる。
 * 先例は pdf-spec-mcp v0.4.5（Issue #13）。
 */
const INSTRUCTIONS = `${PACKAGE_INFO.name} v${PACKAGE_INFO.version}. Compare with \`npm view ${PACKAGE_INFO.name} version\` when freshness matters.

This server WRITES PDFs. It can write a claim of conformance; it cannot make a file conform.

Rules:
  - ensure_pdfa and ensure_tagged write pdfaid / pdfuaid into the XMP: a DECLARATION, not conformance. On a non-conforming file the result lies about itself. Keep the warning they return and measure every declaration with pdf-verify-mcp validate_conformance: "pdfua-1" for ensure_tagged on PDF 1.x, "pdfua-2" on PDF 2.0, and for ensure_pdfa the flavour you passed. If you cannot measure it, do not write the declaration.
  - Always pass outputFile (a name relative to the output folder, e.g. "report.pdf"). Without it the PDF comes back as base64.
  - Paths: only inside the folders the user set at server start (PDF_INPUT_DIRS / PDF_OUTPUT_DIR, or the config file). On OUTSIDE_LOCATIONS or OUTPUT_DIR_NOT_SET, tell the user; do not look for another path. Replacing a file needs overwrite: true.
  - Errors: branch on code (with next_actions and retryable), not on the message text.
  - No signing. Editing a signed PDF breaks its signatures unless preserveSignatures: true (incremental update).
  - ensure_pdfa does not repair fonts, transparency, encryption or JavaScript.
  - A CSV or JSON attachment needs "pdfa-4f", not "pdfa-4".
  - PDF/UA-2 can stand with PDF/A-4.

Versions: an edit keeps the input's PDF version. Only ensure_pdfa "pdfa-4" / "pdfa-4f" (to 2.0) and merge_pdfs pdfVersion change it, never lowering it. A combination that would break a "shall" of the output's version or of a declared standard is refused with INVALID_ARGUMENT. Every result carries output: { pdfVersion, declares } read back from the file; a declaration is still only a claim, so measure it with pdf-verify-mcp. PDF 2.0 is opt-in on the create tools (pdfVersion: "2.0"); with tagged: true it declares PDF/UA-2.

For what the specification requires, ask pdf-spec-mcp. For whether a file meets it, ask pdf-verify-mcp.`;

/**
 * 基準を超える入力を承諾のうえで編集した応答に、そのことを書く（SPEC-WRITER-COMMON-ERRORS-019）。
 * 最上位に `largeFile` を置き、`warnings` に 1 文を足す。基準以下の編集には何も足さない。
 */
function withLargeFile(
  result: unknown,
  largeFile: LargeFileConsent | undefined,
  toolName: string,
): unknown {
  if (!largeFile || typeof result !== 'object' || result === null || Array.isArray(result)) {
    return result;
  }
  const r = result as Record<string, unknown> & { warnings?: unknown };
  // 🔴 merge_pdfs の sizeBytes は入力の合計（SPEC-WRITER-COMMON-ERRORS-010）。0.42.0 は
  //    1 つの入力の大きさのように「the input is」と書いていた
  const subject =
    toolName === 'merge_pdfs'
      ? `the inputs total ${largeFile.sizeBytes.toLocaleString('en-US')} bytes`
      : `the input is ${largeFile.sizeBytes.toLocaleString('en-US')} bytes`;
  const edited = toolName === 'merge_pdfs' ? 'were merged' : 'was edited';
  const note =
    `allowLargeFile: ${subject}, over the ` +
    `size limit of ${largeFile.limitBytes.toLocaleString('en-US')} bytes, and ${edited} in this ` +
    `call only with the caller's consent (ceiling ${largeFile.ceilingBytes.toLocaleString('en-US')} bytes).`;
  const warnings = Array.isArray(r.warnings) ? [...r.warnings, note] : [note];
  return { largeFile, ...r, warnings };
}

export function buildServer(): McpServer {
  const server = new McpServer(
    {
      name: PACKAGE_INFO.name,
      version: PACKAGE_INFO.version,
    },
    { instructions: locationsNotice() + INSTRUCTIONS },
  );

  for (const tool of tools) {
    const handler = toolHandlers[tool.name];
    if (!handler) {
      throw new Error(`No handler registered for tool: ${tool.name}`);
    }
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args: unknown) => {
        try {
          const allowLargeFile =
            typeof args === 'object' &&
            args !== null &&
            (args as { allowLargeFile?: unknown }).allowLargeFile === true;
          const { result, largeFile } = await withLargeFileScope(allowLargeFile, async () =>
            handler(args),
          );
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(withLargeFile(result, largeFile, tool.name), null, 2),
              },
            ],
          };
        } catch (error) {
          const structured = signedGuidanceFor(tool.name, toStructuredError(error));
          logger.error(tool.name, structured.error, error instanceof Error ? error : undefined);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(structured, null, 2) }],
            isError: true,
          };
        }
      },
    );
  }

  return server;
}
