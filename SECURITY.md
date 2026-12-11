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
  Since 0.34.0 the server reads and writes files only inside the folders listed in
  `PDF_WRITER_ALLOWED_DIRS` or `allowedDirs` in `~/.config/pdf-agent-stack/config.json`, and
  refuses every path when neither is set. Allow only the folders the work needs; do not allow your
  home folder as a whole.
- Run the server as a user that can read and write only what it should.
