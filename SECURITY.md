# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately, either through
[GitHub Security Advisories](https://github.com/shuji-bonji/pdf-writer-mcp/security/advisories/new)
or by e-mail to the address on the maintainer's GitHub profile. Do not open a public issue.

Include the version, how the server is started (stdio, or exposed over HTTP through a gateway),
and the steps or a proof of concept. You will get an acknowledgement within a few days, and the
details stay private until a fixed version is published.

## Supported versions

Only the latest published version receives security fixes. Clients started with
`npx -y @shuji-bonji/pdf-writer-mcp` (without `@latest`) can keep running an older cached
version; use `@latest` or pin the fixed version.

## Scope and deployment notes

- This server speaks stdio only and has no authentication. If you expose it over HTTP, put
  authentication in front of it.
- The tools are called by an LLM, whose arguments can be steered by the documents it reads.
  Since 0.35.0 the server reads files only inside the input folders (`PDF_INPUT_DIRS` /
  `inputDirs`) and the output folder (`PDF_OUTPUT_DIR` / `outputDir`), set in the environment or
  in `~/.config/pdf-agent-stack/config.json`, and writes only inside the output folder
  (`outputFile` / `outputFolder` are relative to it; an existing file needs `overwrite: true`).
  Every path is refused when neither folder is set. Set only the folders the work needs; do not
  set your home folder as a whole.
- Run the server as a user that can read and write only what it should.
