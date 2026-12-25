# pdf-writer-mcp

[![CI](https://github.com/shuji-bonji/pdf-writer-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/shuji-bonji/pdf-writer-mcp/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@shuji-bonji/pdf-writer-mcp.svg)](https://www.npmjs.com/package/@shuji-bonji/pdf-writer-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[日本語](./README.ja.md)

MCP server that **creates** PDFs from text, Markdown, or tabular data and **edits** existing ones (metadata and page operations). Built on [normativepdf](https://github.com/shuji-bonji/normativepdf) — a clause-driven PDF library in which every behaviour is tied to an ISO 32000 clause — with CJK font embedding via harfbuzz subsetting.

Part of the PDF family alongside [pdf-reader-mcp](https://github.com/shuji-bonji/pdf-reader-mcp) (structure analysis) and [pdf-verify-mcp](https://github.com/shuji-bonji/pdf-verify-mcp) (authenticity verification). Where `pdf-reader-mcp` tells you *what is in* a PDF and `pdf-verify-mcp` tells you *whether it is genuine*, `pdf-writer-mcp` is the one that *writes it*.

## Tools

> [!IMPORTANT]
> **Files are read and written only in the folders set when the server starts** (since 0.35.0; see [Folders](#folders-required-since-0350)). Input paths (`inputPath`, `inputPaths`, `attachmentPath`, `fontPath`) may be relative to those folders. Output goes to `outputFile` (and `outputFolder` for `split_pdf`), a name relative to the output folder; `outputPath` and `outputDir` were removed in 0.35.0. Paths containing `..` are rejected. Input PDFs larger than 100 MB are also rejected.

### Creation

| Tool | Purpose |
|------|---------|
| `create_text_pdf` | Plain text — honours `\n`, blank lines separate paragraphs, long lines wrap |
| `create_markdown_pdf` | Markdown — headings, paragraphs, bullet/ordered lists, code blocks, quotes, rules, tables |
| `create_table_pdf` | Ruled tables — automatic column widths, cell wrapping, headers repeated across page breaks |

Shared options: `outputFile`, `overwrite`, `returnBase64`, `fontPath`, `fontSize`, `pageSize` (A4/A3/A5/LETTER/LEGAL), `margin`, `title`, `drawTitle`, `author`, `onMissingGlyph`, `tagged`, `lang`, `pdfVersion`.

### PDF 2.0 output (v0.16.0)

Pass `pdfVersion: "2.0"` to write an ISO 32000-2 file. The default stays `"1.7"`, and its bytes are unchanged.

The version is not only a header. ISO 32000-2 attaches two obligations to it, and both are met:

- **trailer `/ID`** becomes Required (Table 15). Both elements are equal on a first write (R-14.4-6), and the value stays deterministic under `SOURCE_DATE_EPOCH`.
- **the Info dictionary** keeps only `CreationDate` and `ModDate` (§14.3.3); the title, author and producer move to the XMP metadata stream, where PDF 2.0 says document metadata belongs.

```jsonc
{ "text": "Body.", "title": "Report", "pdfVersion": "2.0" }
```

With `tagged: true`, a 2.0 file declares **PDF/UA-2** (ISO 14289-2) instead of PDF/UA-1, which allows only PDF 1.0 to 1.7 (ISO 14289-1 §6.1). See [PDF/UA-2](#pdfua-2-v0270) below. Up to v0.26.x the combination was refused.

### Tagged PDF / PDF/UA (v0.5.0)

Pass `tagged: true` to produce an accessible, tagged PDF conforming to **PDF/UA-1 (ISO 14289)**. Output is verified compliant by veraPDF (`--flavour ua1`, 106/106 rules).

```jsonc
{ "markdown": "# Title\n\nBody.", "title": "Report", "tagged": true, "lang": "en" }
```

Markdown maps onto the structure tree: headings → `H1`–`H6`, lists → `L`/`LI`/`LBody`, tables → `Table`/`TR`/`TH`/`TD` (headers get `/Scope`), quotes → `BlockQuote`, code → `Code`. Rules, borders and code backgrounds become artifacts. Under PDF/UA-1, heading levels are normalised so they start at H1 and never skip — a Markdown `# → ###` jump becomes `H1 → H2` in the structure, while visual sizes stay as authored (PDF/UA-2 keeps the level as written; see below).

PDF/UA mandates a document title, so `tagged: true` requires `title`. The title is always written to the metadata (`dc:title`) and, by default, also drawn as the first `H1`. When the Markdown already starts with its own `# …` heading, pass `drawTitle: false`: the title then stays in the metadata only, and the first body heading becomes `H1` (`## → ###` becomes `H1 → H2`). Output stays PDF/UA-1 compliant (veraPDF 106/106). `lang` (BCP 47) is inferred from the text when omitted and reported via `warnings` — pass it explicitly when you know it, since a wrong `/Lang` makes screen readers mispronounce the text.

> [!NOTE]
> Tagging is opt-in — default output is unchanged.
>
> Machine validation (veraPDF) only sees whether things *exist*. It cannot judge whether reading order or alt text are *appropriate* — human review still matters.

#### PDF/UA-2 (v0.27.0)

Add `pdfVersion: "2.0"` to `tagged: true` and the file is written as **PDF/UA-2 (ISO 14289-2:2024)** on PDF 2.0. The default (1.7, PDF/UA-1) is unchanged.

```jsonc
{ "markdown": "# Title\n\nBody.", "title": "Report", "tagged": true, "pdfVersion": "2.0", "lang": "en" }
```

What differs from the PDF/UA-1 output, with the clause behind each:

| | PDF/UA-1 (1.7) | PDF/UA-2 (2.0) |
|---|---|---|
| XMP declaration (§5) | `pdfuaid:part` 1 | `pdfuaid:part` 2 and `pdfuaid:rev` 2024 |
| Namespaces (§8.2.4, §8.2.5.2) | none (the default PDF 1.7 namespace) | `Document` and every type the PDF 2.0 namespace has get `/NS` → `http://iso.org/pdf2/ssn`; `BlockQuote` and `Code`, which it lacks, stay in the PDF 1.7 namespace |
| Drawn title (§8.2.5.13) | first `H1` | `Title` (not a heading) |
| Markdown headings (§8.2.5.12) | normalised to start at H1 and never skip | the level as written (`#` → `H1`, `###` → `H3`) |
| Nested lists | inside the parent item's `LBody` | directly in the parent `L`, right after the item (ISO 32000-2 §14.8.4.8.2) |

Measured with veraPDF 1.30.0 (`pdfua-2`, 1,728 rules): the output of all three create tools, `ensure_tagged` on an untagged PDF 2.0 file, and `ensure_pdfa(flavour: "pdfa-4")` on a PDF/UA-2 file all pass, and the last one also passes PDF/A-4 (109/109).

Edits keep the declaration: when a tool rebuilds the XMP, `pdfuaid:rev` is carried with `pdfuaid:part`, and `dc:title` is kept when the Info dictionary has no `Title` (PDF 2.0 output does not put one there). `add_bookmarks` writes structure destinations on a PDF/UA-2 file, as §8.8 requires: a GoTo action whose `SD` names the structure element that starts on the target page, with `D` kept as the page destination for viewers that do not read `SD`. A page with no structure content keeps a page destination and is named in `warnings`.

### Versions and declarations

An edit writes the PDF version of its input. Only an explicit conversion changes it: `ensure_pdfa` with `flavour: "pdfa-4"` / `"pdfa-4f"` (to PDF 2.0), and `merge_pdfs` with `pdfVersion`. Versions are never lowered.

- Anything that would break a *shall* of the output's version, or of a standard the file declares, is refused with `INVALID_ARGUMENT`. The message names the input's version and declarations; `next_actions` gives a call that fits. Examples: `merge_pdfs` over PDF 2.0 and PDF 1.x inputs without `pdfVersion`, and `ensure_pdfa(flavour: "pdfa-3b")` on any PDF 2.0 input (PDF/A-3 needs a `%PDF-1.n` header).
- A form that the output's version deprecates is written the way that version prescribes. On a PDF 2.0 input, `set_metadata` writes to XMP and adds no Info entries (ISO 32000-2 §14.3.3); on a PDF/UA-2 input it also moves the existing Info entries to XMP and removes them (ISO 14289-2 §6.2). When Info entries move to XMP (`merge_pdfs` with `pdfVersion: "2.0"`, `ensure_pdfa` with PDF/A-4, `set_metadata` on PDF/UA-2, `ensure_tagged` on PDF 2.0), `Creator` keeps its value in `xmp:CreatorTool` (no `xmp:CreatorTool` is written when the input has no `Creator`), and `pdf:Producer` names this server; the input's `Producer` value is given in `warnings` (ISO 32000-2 §14.3.3 Table 349).
- A mix the standard allows is written and reported. Structure elements that `add_annotation` and `tag_form_fields` add to a PDF/UA-2 file have no `/NS`, so they sit in the PDF 1.7 namespace (§8.2.4 allows it); `warnings` says so.

Every tool result carries `output`, read back from the written file:

```json
{ "output": { "pdfVersion": "2.0", "declares": { "pdfua": 2, "pdfa": "4" } } }
```

`declares.pdfua` is `pdfuaid:part`; `declares.pdfa` joins `pdfaid:part` and `pdfaid:conformance` (`"3b"`, `"4"`, `"4f"`). A key is absent when nothing is declared. A declaration is only a claim — measure it with pdf-verify-mcp.

When a tool rewrites the XMP (`set_metadata`, `ensure_pdfa`), the values you did not pass are carried over as written: the other languages of `dc:title`, every name in `dc:creator`, and properties in namespaces this server does not know. Changing `title` replaces the `x-default` entry and names the other languages in `warnings`.

### Editing — page operations

| Tool | Purpose |
|------|---------|
| `merge_pdfs` | Concatenate 2–50 PDFs in order; metadata inherited from the first file. Inputs that mix PDF 2.0 and PDF 1.x need `pdfVersion: "2.0"` |
| `split_pdf` | One output file per page range |
| `extract_pages` | Extract pages in the requested order (doubles as reordering) |
| `delete_pages` | Remove pages (deleting every page is rejected) |
| `reorder_pages` | Reorder by an explicit permutation of all pages |
| `rotate_pages` | Rotate clockwise (90/180/270), accumulating over existing rotation. Edits in place, so the warning below does not apply |

> [!WARNING]
> **The five tools other than `rotate_pages` rebuild the document from its pages.**
>
> - Carried over: attachments (`/Names /EmbeddedFiles`, `/AF`), `/Lang`, `/ViewerPreferences`, `/OutputIntents`, and the named destinations in `/Names /Dests` that point at a page in the output (since v0.30.0)
> - Not carried over: the tagged structure tree, XMP, and anything else tied to page numbers or page references (bookmarks, page labels, the PDF 1.1 catalog `/Dests`)
> - Only the pages you asked for are written. A reference to any other page (a link to a page that was not taken, say) is written as `null` (since v0.30.0; until then such references copied the whole document into the output, #34)
> - A link annotation that names its destination (ISO 32000-2 §12.3.2.4) loses its `/Dest`, or its GoTo `/A`, when that name is not in the output; the annotation stays (since v0.31.0, #38). Because the PDF 1.1 catalog `/Dests` is not carried over, links that name a destination with a name object always lose it
> - Whatever is lost is reported in `warnings` — nothing disappears silently

Page specs use `"1,3-5,8-"` (1-based; `-3` means up to page 3, `8-` means page 8 to the end). Order is preserved and duplicates are removed.

### Editing — adding to and repairing documents

| Tool | Purpose |
|------|---------|
| `set_metadata` | Update Info dictionary fields (`title` / `author` / `subject` / `keywords` / `creator`), preserving the rest. On documents carrying XMP, `dc:title` etc. are kept in sync (PDF/UA and PDF/A declarations preserved). `tdmReservation` (0 \| 1) and `tdmPolicy` write the W3C **TDMRep** rights statement to XMP (`tdm:reservation` / `tdm:policy`, namespace `http://www.w3.org/ns/tdmrep/`); a document without XMP gets one, and a PDF/A document also gets the schema described in `pdfaExtension:schemas`, so veraPDF does not fail ISO 19005-2 6.6.2.3 on it (v0.22.0) |
| `add_bookmarks` | Set the outline (bookmarks); nestable via `children`, replaces any existing outline |
| `add_annotation` | Add a sticky note (`text`), `highlight`, or `square` annotation. On tagged PDFs the annotation is nested in an `Annot` element and stays PDF/UA conformant — pass `alt` to describe it. On PDF/UA-2, `alt` is also written as `Contents` (§8.9.4.2 requires them to match), and a different `contents` is refused |
| `attach_file` | Embed a file (`/Names /EmbeddedFiles` + catalog `/AF` + `/AFRelationship`) — the PDF/A-3 shape. On a document that declares PDF/UA-2, pass `description`: without it the attachment has no `/Desc`, a PDF/UA-2 check fails (veraPDF rule `8.14.1-1`), and `warnings` says so (the file is still written; no `/Desc` is made up) |
| `stamp_page_numbers` | Stamp page numbers (`{n}` / `{total}`, six positions, `pages`, `startAt`). Becomes an artifact on tagged PDFs, so conformance holds |
| `fill_form` | Fill AcroForm fields. Japanese values via an embedded font; can flatten in the same pass |
| `flatten_form` | Flatten a form into static content. Refuses tagged PDFs by default (breaks PDF/UA) |
| `tag_form_fields` | Repair the form inside a tagged PDF for PDF/UA-1 (nest widgets in `Form`, set `/Tabs S`, add `/TU` alternate names; pass `labels` for human-readable names). On PDF/UA-2, widgets also get `/Contents` (§8.10.2.3). Idempotent |
| `ensure_tagged` | Put an existing PDF into the PDF/UA-1 container → [Scaffolding an untagged PDF](#scaffolding-an-untagged-pdf-ensure_tagged) |
| `ensure_pdfa` | Put an existing PDF into the **PDF/A-3b / PDF/A-4 / PDF/A-4f** container (`flavour`) → [The archival container](#the-archival-container-ensure_pdfa) |
| `add_watermark` | Overlay a diagonal watermark ("社外秘" / "DRAFT"). Behind the body content by default; artifact on tagged PDFs |

Shared options: `outputFile`, `overwrite`, `returnBase64`, `allowBreakingSignatures`.

`attach_file` and PDF/A are not requirements of Japan's Electronic Bookkeeping Act (電子帳簿保存法): its rule for electronic transactions (Enforcement Regulation Art. 4(1)) asks for a timestamp, a system that records or prevents corrections, or internal rules against unjustified changes. (Until 0.37.x this note was in the tool description; it moved here so that searches for the Act do not land on `attach_file`.)

> [!IMPORTANT]
> **Editing signed PDFs**: an ordinary save rewrites the whole file, so editing invalidates existing signatures. A PDF with a signature dictionary (an indirect dictionary in the cross-reference table that has both `/ByteRange`, readable as an array of integer pairs, and `/Contents` — the same rule as pdf-verify-mcp's `verify_signatures`; in an encrypted PDF, any such array in the file) is refused by default with `SIGNED_PDF`, and `detail.byteRanges` counts the arrays by whether they fit this file: `found`, `fits` (they point at the `<` and `>` around `/Contents`), `doesNotFit` (they point outside the file or elsewhere — the file was rewritten after signing) and `notChecked` (a `/SubFilter` whose layout is not checked). No digest is computed; checking signatures is pdf-verify-mcp's `verify_signatures`.
>
> - `preserveSignatures: true` — appends an ISO 32000 incremental update that leaves the existing bytes unchanged (§12.8.1 NOTE 1). With `outputFile` (and without `returnBase64`), the input is read in parts of at most 64 KiB and the output is a copy of the input with the update appended. For `set_metadata`, `add_annotation`, `add_bookmarks` and `attach_file`, memory use does not grow with the input (199 MiB and 157 MiB signed inputs: 101–108 MiB), and the input size limit below does not apply to them (v0.41.0). `stamp_page_numbers`, `add_watermark` and `ensure_tagged` rewrite page content streams, so their memory grows with the size of those streams (444–473 MiB for a 150 MiB content stream). If the input changes while it is read, the edit is refused with `INVALID_ARGUMENT` (`detail.reason: "FILE_CHANGED"`) and no output is written. Refused when no array fits this file; when some arrays do not fit or were not checked, the response's `warnings` say how many. Supported by every editing tool that adds to a document: `add_annotation`, `set_metadata`, `add_bookmarks`, `tag_form_fields`, `ensure_tagged`, `attach_file`, `stamp_page_numbers`, `add_watermark` (on tagged PDFs the structure-tree changes ride the same increment)
> - `allowBreakingSignatures: true` — rewrite the whole file anyway, invalidating the signatures. The `warnings` say that the signature dictionaries remain in the output with `/ByteRange` values that describe the input, not the output
> - Certified documents (DocMDP) are refused when the change type is not permitted by the certification level (§12.8.2.2)

> [!IMPORTANT]
> **Editing encrypted PDFs**: pdf-writer-mcp does not rewrite an encrypted file as a whole. With `preserveSignatures: true`, eight tools append an incremental update whose strings and streams are encrypted with the key of the document (ISO 32000-2 §7.5.6, §7.6.2), whether or not the file is signed. Everything else on an encrypted input is refused with `ENCRYPTED_PDF`.
>
> - Which files: the Standard security handler with `V` 5, `R` 6 and `AESV3` (AES-256), opened with the empty user password, with `/Perms` agreeing with `/P` and an unbroken `/Prev` chain. Otherwise `detail.encryption.reason` says why: `KEY_NOT_DERIVED`, `UNSUPPORTED_ENCRYPTION`, `PERMS_MISMATCH` or `BROKEN_CHAIN`. There is no `password` argument
> - Permissions: the file is opened with user access, so the tools keep to the permissions in `/P` (§7.6.4.2 Table 22). ISO 32000-2 puts that duty on PDF readers (§7.6.4.1) and has no sentence about writers; following it here is this server's policy. An edit that `/P` does not allow is refused with `ENCRYPTION_PERMISSION_DENIED` (`detail.p`, `detail.requiredBits`, `detail.missingBits`), and the error does not suggest decrypting the file
>
>   | Tool | Bits of `/P` it needs |
>   | --- | --- |
>   | `add_bookmarks` | 11 (Table 22 names bookmarks) |
>   | `add_annotation` | 6; in a tagged PDF, 6 and 4 |
>   | `tag_form_fields` | 6 and 4 |
>   | `set_metadata`, `attach_file`, `ensure_tagged`, `stamp_page_numbers`, `add_watermark` | 4 (an interpretation: Table 22 does not name these edits) |
>
> - `ensure_pdfa`, `fill_form`, `flatten_form` and the page tools (`merge_pdfs`, `split_pdf`, `extract_pages`, `delete_pages`, `reorder_pages`, `rotate_pages`) refuse encrypted files
> - The initialization vectors are random, so two runs with the same arguments give different bytes after the input, even with `SOURCE_DATE_EPOCH` set
> - Checked with pyHanko-signed AES-256 files: after each of the eight tools, `qpdf --check` reports no errors, and poppler's `pdfsig` and pdf-verify-mcp's `verify_signatures` report the signature as valid, as before the edit. Not checked in Acrobat
>
> Measured: stacked increments on a really-signed PDF keep pdf-verify-mcp reporting **VALID**, and incremental structure updates on tagged PDFs stay veraPDF **COMPLIANT (106/106)**.

### Scaffolding an untagged PDF (`ensure_tagged`)

`ensure_tagged` puts an existing PDF into the PDF/UA-1 container. On tagged input the structure tree is left untouched and only missing document-level requirements are repaired (`MarkInfo`, `/Lang`, `DisplayDocTitle`, XMP). On a document that never had a structure tree, a **minimal scaffold** is created — each page's content wrapped in a single `P` element, which makes the text reachable by assistive technology and passes veraPDF (measured: 106/106).

A PDF/A declaration in the input XMP (`pdfaid:part`, `conformance`, `rev`, `amd`) is kept as it was, so a PDF/A-4 file tagged with `ensure_tagged` still declares PDF/A-4 and PDF/UA-2 (`output.declares` reports both). Whether the tagging kept the PDF/A requirements is still for veraPDF to judge.

> [!WARNING]
> **This is a scaffold, not accessibility.** A machine cannot infer meaning, so headings, lists, tables, reading order and figure alt text are *not* produced. The tool says so in its `warnings`. (Wrapping the content in `Artifact` would also pass veraPDF while hiding the body from screen readers — conformance theatre, deliberately not implemented.) Where you control the source, `create_*` with `tagged: true` produces real structure; `ensure_tagged` is for documents you were handed.

### The archival container (`ensure_pdfa`)

`ensure_pdfa` is the archival (PDF/A-3b) counterpart of `ensure_tagged`. It adds only the document-level requirements:

- trailer `/ID` (ISO 32000-1 §14.4)
- an sRGB output intent (`GTS_PDFA1`; ICC profile generated and embedded)
- the XMP `pdfaid` declaration (the creation date is inherited from Info `/CreationDate`)

> [!WARNING]
> Content streams, fonts and the structure tree are untouched — so this **does not make a PDF conform**. Write the declaration, then measure it: verify with pdf-verify-mcp's `validate_conformance(flavour: "pdfa-3b")`. Measured on the electronic-bookkeeping sample: veraPDF **146/146 COMPLIANT**, PDF/UA-1 still **106/106**, attachment preserved.

Since v0.17.0 the result also carries `declarationRisks` when the claim is **already known to be false**. Two risks are reported. `FONT_NOT_EMBEDDED`: PDF/A requires every font to be embedded and `ensure_pdfa` does not embed fonts, so a document drawn with the standard 14 faces fails validation regardless of how correct its document-level structure is. `NO_EMBEDDED_FILE`: `flavour: "pdfa-4f"` on a document with no embedded file (veraPDF fails it on `ISO 19005-4:2020 6.9-5`); use `pdfa-4`, or add the file with `attach_file` first. The declaration is still written — the verdict belongs to veraPDF — but the caller can now branch on the risk instead of parsing the warning text. `addedRequirements` lists only what the call added or changed: running `ensure_pdfa` again with the same flavour does not list the `pdfaid` items or the Info dictionary again.

Since v0.24.0 the result carries `previousDeclaration` — the PDF/A the input already claimed, as `{ part, conformance }`, or `null` — **in place of `wasDeclared`** (a boolean that did not say whether the earlier claim matched the requested flavour). This is a breaking change.

**`ensure_pdfa` refuses `pdfa-4` / `pdfa-4f` for an input that declares PDF/UA-1** (v0.24.0). PDF/A-4 sets the header to PDF 2.0, while PDF/UA-1 allows versions 1.0 to 1.7 (ISO 14289-1 §6.1), so the file would fail one of its two claims. The error is `INVALID_ARGUMENT` with `next_actions` pointing at `flavour: "pdfa-3b"`, which keeps the 1.7 header.

Since v0.27.0 a **PDF/UA-2** input is the other way round: `pdfa-4` / `pdfa-4f` are accepted (both standards are built on PDF 2.0), and `pdfa-3b` is refused with `next_actions` pointing at `flavour: "pdfa-4"` — PDF/A-3 requires a PDF 1.x header (veraPDF rule ISO 19005-3:2012 6.1.2-1) and PDF/UA-2 requires 2.0.

#### PDF/A-4 (v0.16.0)

`flavour: "pdfa-4"` targets ISO 19005-4 instead. It is built on PDF 2.0, so on top of the three items above it rewrites the header to 2.0 and **removes the Info dictionary** — PDF/A-4 does not allow one unless the catalog has `/PieceInfo`, which is stricter than ISO 32000-2 §14.3.3. `pdfaid:rev` is written and `pdfaid:conformance` is not, because PDF/A-4 has no conformance level.

**If the document carries attachments, use `"pdfa-4f"`.** Plain PDF/A-4 requires every embedded file to be PDF/A itself, so attaching a CSV or JSON — the electronic-bookkeeping case — makes it non-conformant. `"pdfa-4f"` is the variant for exactly that.

Measured with veraPDF 1.30.0: `pdfa-4` **109/109 COMPLIANT**, and the same document with a CSV attached is 108/109 as `pdfa-4` but **109/109 as `pdfa-4f`**.

`preserveSignatures` is refused with a PDF/A-4 flavour unless the input is already PDF 2.0: an incremental update cannot rewrite byte 0 of the file, and doing so anyway would break the signature it was meant to preserve.

## Install

```json
{
  "mcpServers": {
    "pdf-writer": {
      "command": "npx",
      "args": ["-y", "@shuji-bonji/pdf-writer-mcp@latest"],
      "env": {
        "PDF_INPUT_DIRS": "/absolute/path/to/pdf-in:/absolute/path/to/fonts",
        "PDF_OUTPUT_DIR": "/absolute/path/to/pdf-out",
        "PDF_WRITER_FONT": "/absolute/path/to/NotoSansJP-Regular.otf"
      }
    }
  }
}
```

`PDF_WRITER_FONT` lets every tool omit `fontPath` and still render CJK text.

> [!TIP]
> **Use `@latest` (or pin a version).** `npx -y <pkg>` without a version keeps running whatever it cached the first time — `-y` only skips the install prompt, it does not check for updates. A bare specifier will happily run a months-old release. `@latest` makes npx check the registry on each start; pin `@0.5.0` instead if you want reproducibility. To clear a stale cache: `rm -rf ~/.npm/_npx`.

## Folders (required since 0.35.0)

This server reads and writes files **only in the folders you set when starting it**, and the
setting is **required**. The folders are set by purpose, and the same settings are shared by
pdf-reader-mcp and pdf-verify-mcp:

- **Input folders** (`PDF_INPUT_DIRS` / `inputDirs`): where input PDFs, attachments and fonts are.
  The server only reads them. Several can be set.
- **Output folder** (`PDF_OUTPUT_DIR` / `outputDir`): the one folder the server writes to. It can
  read it too, so a PDF it just made can be edited again by name.

Reading — `inputPath`, each of `inputPaths`, `attachmentPath` and `fontPath`:

- An **absolute** path must be inside one of the folders above after symbolic links are resolved;
  otherwise the call is refused with `INVALID_ARGUMENT` (`detail.reason: "OUTSIDE_LOCATIONS"`)
  before anything is read or written.
- A **relative** path (for example `contracts/draft.pdf`) is looked up in each input folder and in
  the output folder. One match is used. Several matches are refused with
  `detail.reason: "AMBIGUOUS_PATH"` and the absolute candidates in `detail.candidates`. No match
  returns `DOC_NOT_FOUND` (`detail.reason: "NOT_FOUND_IN_LOCATIONS"`).

Writing — `outputFile` (and `outputFolder` for `split_pdf`):

- A name relative to the output folder, such as `report.pdf` or `2026/report.pdf`. Missing
  subfolders are created. `outputFile` must end with `.pdf`. Absolute paths and `..` are refused
  (`detail.reason: "INVALID_OUTPUT_NAME"`), and so is a symbolic link inside the output folder
  that leads outside it (`OUTSIDE_OUTPUT_DIR`).
- An existing file is replaced only with `overwrite: true`; otherwise the call is refused with
  `detail.reason: "OUTPUT_EXISTS"` and nothing is written. `split_pdf` writes no part when any of
  them already exists.
- Omit `outputFile` to receive the PDF as base64 (the create tools work with no folder set at all).

A refusal's `detail` names the argument (`argument`), the path as given (`path`), the input
folders (`inputDirs`) and the output folder (`outputDir`).

Set the folders in one of two ways:

- `PDF_INPUT_DIRS` (absolute folders separated by `:`, or `;` on Windows) and `PDF_OUTPUT_DIR`
  (one absolute folder) in the server's `env`, as in the example above.
- `inputDirs` and `outputDir` in the config file `~/.config/pdf-agent-stack/config.json`
  (`$XDG_CONFIG_HOME/pdf-agent-stack/config.json`; `PDF_AGENT_STACK_CONFIG` points elsewhere).
  **Use this when the server is installed as a plugin**: plugin hosts do not pass environment
  variables to the server. The environment variable wins when both are set; the file is read on
  every call, so editing it needs no restart.

```json
{
  "inputDirs": ["/Users/me/Documents/pdf-in", "/Users/me/Library/Fonts"],
  "outputDir": "/Users/me/Documents/pdf-out"
}
```

- **Not set:** the server still starts, but prints a banner to stderr, puts an
  `IMPORTANT — NOT CONFIGURED` notice at the top of its `instructions`, and refuses every path
  (`detail.reason: "LOCATIONS_NOT_SET"`; `outputFile` without an output folder is
  `OUTPUT_DIR_NOT_SET`).
- **`allowedDirs` / `PDF_WRITER_ALLOWED_DIRS` of 0.34.0 are not read.** Move the folders you read
  from to `inputDirs` and the folder you write to to `outputDir`. While the old setting is still
  there, the server prints a warning on stderr.
- A relative, missing or non-folder entry is ignored and named on stderr.
- Fonts passed in `fontPath` must be in a readable folder too. `PDF_WRITER_FONT` is not checked:
  it is set by whoever starts the server, not by the model.
- Not covered: swapping a symbolic link between the check and the read or write (an attacker who
  can already run processes on the same machine), and authentication when the server is exposed
  over HTTP (it speaks stdio only).

Why: the tools are called by an LLM, and the documents it reads can steer the arguments. Up to
0.33.1, `attach_file` could embed any file the process could read (an SSH key, `.env`) into a PDF,
and `outputPath` could overwrite any file the process could write. 0.34.0 limited both to one set
of allowed folders; 0.35.0 separates the folders to read from the one folder to write to, so a
folder you only meant to read from cannot be written.

## Fonts

The standard PDF font (Helvetica) covers the **218 characters of WinAnsiEncoding** (ISO 32000-1 Annex D.2): ASCII, Latin-1 letters and signs, and curly quotes, dashes, `€`, `…`, `™` and a few more. Text with any other character from U+0100 up (Japanese, `ł`, `✔`, …) is refused with `FONT_REQUIRED`, and the error names the characters. To render such text, point `fontPath` or `PDF_WRITER_FONT` at an embeddable **single-face** font (`.ttf` / `.otf`).

- Recommended source: [Noto Sans JP (SubsetOTF/JP)](https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/JP) — static, single-face, SIL OFL.
- **`.ttc` (TrueType Collection) is not supported** — the file is detected and rejected. Extract a single face first:

  ```bash
  python3 -c "from fontTools.ttLib import TTCollection; \
    TTCollection('NotoSansCJK-Regular.ttc').fonts[0].save('NotoSansCJKjp-Regular.otf')"
  ```

### Missing glyphs

Characters absent from the font (e.g. ✔ U+2714, which Noto Sans JP does not include) would otherwise be embedded as `.notdef` and render as silent blanks. `onMissingGlyph` controls this:

| Value | Behaviour |
|-------|-----------|
| `error` (default) | Fail, listing the offending characters as `"✔" (U+2714)` |
| `replace` | Substitute 〓 (or `?` when the font lacks 〓, which is always the case for the standard font) and report via `warnings` |
| `ignore` | Render as blanks and report via `warnings` (the characters are not dropped silently) |

## Result

```jsonc
{
  "path": "/abs/out.pdf",     // when outputFile is given (absolute path inside the output folder)
  "base64": "JVBERi0xLj...",  // when returnBase64, or outputFile is omitted
  "pageCount": 3,
  "bytes": 91788,
  "font": "NotoSansJP-Regular.otf",
  "warnings": ["Replaced 1 unsupported character(s) with \"〓\": \"✔\" (U+2714)"]
}
```

Editing tools return the same shape without `font`; `split_pdf` returns `{ files: [...], count }`.

## Errors (v0.7.0)

Errors are structured, following the same contract as `pdf-reader-mcp`: a stable `code` for programs, plus `next_actions` an LLM agent can act on. Writer-specific guards are all expressed as *retryable with an explicit flag*:

```jsonc
{
  "error": "\"/in/signed.pdf\" holds 1 signature dictionary (/ByteRange). …",
  "code": "SIGNED_PDF",
  "retryable": true,
  "next_actions": [
    {
      "action": "retry_with_allowBreakingSignatures",
      "reason": "Only if invalidating the signatures by rewriting the whole file is acceptable…",
      "example": { "allowBreakingSignatures": true }
    }
  ],
  "detail": { "byteRanges": { "found": 1, "fits": 1, "doesNotFit": 0, "notChecked": 0 } }
}
```

Codes: `INVALID_ARGUMENT`, `DOC_NOT_FOUND`, `FONT_NOT_FOUND`, `INVALID_PDF`, `ENCRYPTED_PDF`, `ENCRYPTION_PERMISSION_DENIED`, `UNSUPPORTED_PDF_FEATURE` (XFA), `FILE_TOO_LARGE`, `INTERNAL_ERROR`, and the writer guards `SIGNED_PDF` (`allowBreakingSignatures`), `TAGGED_PDF` (`allowBreakingTags`), `FONT_REQUIRED` (`fontPath`), `MISSING_GLYPH` (`onMissingGlyph`).

Since v0.23.3 every error carries `retryable`, fixed per code (PDF family contract, pdf-agent-stack `docs/specs/06` §2.3): `true` for `INVALID_ARGUMENT`, `FONT_REQUIRED`, `FONT_NOT_FOUND`, `MISSING_GLYPH`, `SIGNED_PDF`, `TAGGED_PDF` and (since v0.36.0) `FILE_TOO_LARGE` — changing an argument, a flag or the server's settings can make the same edit succeed — and `false` for the rest. `error`, `hint` and `next_actions[].reason` are English; the values of `next_actions[].action` and `example` do not change.

### Input size limit (v0.36.0)

An input PDF larger than 200 MiB is refused with `FILE_TOO_LARGE` before its content is read, except by `set_metadata`, `add_annotation`, `add_bookmarks` and `attach_file` with `preserveSignatures: true` and `outputFile` (without `returnBase64`), which read the input in parts (v0.41.0). Those four still apply the limit before reading the whole file when the cross-reference chain is broken and has to be recovered. Set the environment variable `PDF_WRITER_MAX_FILE_SIZE_MB` (in MiB) where the server is started to change the limit. `merge_pdfs` applies the same limit to the total size of its inputs. The response gives the size and the limit in bytes, and how to raise the limit:

```json
{
  "error": "The file is 209,716,037 bytes (200 MiB), over this server's limit of 209,715,200 bytes (200 MiB).",
  "code": "FILE_TOO_LARGE",
  "retryable": true,
  "hint": "…set the environment variable PDF_WRITER_MAX_FILE_SIZE_MB (in MiB) to 201 or more…",
  "next_actions": [
    { "action": "allow_large_file", "reason": "…", "example": { "arguments": { "allowLargeFile": true } } },
    { "action": "raise_size_limit", "reason": "…", "example": { "env": { "PDF_WRITER_MAX_FILE_SIZE_MB": "201" } } }
  ],
  "detail": { "sizeBytes": 209716037, "limitBytes": 209715200, "envVar": "PDF_WRITER_MAX_FILE_SIZE_MB", "ceilingBytes": 1073741824 }
}
```

When `merge_pdfs` refuses the total, `detail` also has `reason: "TOTAL_INPUT_SIZE"` and `argument: "inputPaths"`, and `sizeBytes` is the total. An edit holds the whole input in memory: a 199 MiB specimen took 512–530 MiB of resident memory, and merging two of them 925 MiB (measured on 0.35.1 with only the limit constant changed; signed documents, Tagged PDF and `returnBase64` were not measured). Through 0.35.x the limit was a fixed 100 MiB per file, `retryable` was `false`, and `merge_pdfs` did not limit the total. The attachment limit of `attach_file` (100 MiB) is unchanged.

**`allowLargeFile` edits an input over the limit in one call (v0.42.0).** Every editing tool that opens an input PDF accepts `allowLargeFile` (default `false`). With `true`, an input over `PDF_WRITER_MAX_FILE_SIZE_MB` is edited if it is not over the ceiling `PDF_WRITER_MAX_FILE_SIZE_CEILING_MB` (in MiB, default 1024; a value below the limit is raised to it). `merge_pdfs` compares the total. The consent applies to that call only. The response then carries `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` at the top and a sentence in `warnings`. Without `allowLargeFile`, `FILE_TOO_LARGE` offers `allow_large_file` first and has `detail.ceilingBytes`. An input over the ceiling is refused with `detail.reason: "OVER_CEILING"`, `ceilingBytes`, `ceilingEnvVar`, and `next_actions` `raise_size_ceiling` only. Memory still grows with the input (see above); ask the user before passing `allowLargeFile: true`.

### Form arguments that do not match the document (v0.36.0)

`fill_form` and `tag_form_fields` return `INVALID_ARGUMENT` (`retryable: true`) when a field name, a value or an option does not match the form, and write no file. `detail.reason` is `UNKNOWN_FIELD`, `VALUE_TYPE_MISMATCH`, `UNKNOWN_OPTION` or `FIELD_NOT_FILLABLE` (a signature or push-button field), and `detail.field` is the name that was passed. `UNKNOWN_FIELD` lists the document's fields in `detail.availableFields` (`{ name, kind }`), `UNKNOWN_OPTION` lists the field's options in `detail.availableOptions`; both hold at most the first 1,000, with the full number in `detail.count`. Through 0.35.1 these five cases returned `INTERNAL_ERROR` (`retryable: false`).

## Deterministic output (v0.7.0)

Set the `SOURCE_DATE_EPOCH` environment variable (UNIX seconds, per the [reproducible-builds.org](https://reproducible-builds.org/docs/source-date-epoch/) convention) to pin `CreationDate`, `ModificationDate` and XMP timestamps. The same input then yields byte-identical output — useful for diffing, caching, and reproducible tests. Invalid values raise an error rather than being ignored.

## Text extraction

Generated PDFs are selectable, copyable, searchable, and screen-reader accessible: a ToUnicode CMap (§9.10.3) is written even for embedded subset fonts. This is covered by regression tests (`extract.test.ts`, `render.test.ts`).

Lines keep their word breaks in the text itself (ISO 32000-2 §14.8.2.6.2): a line wrapped at a space ends with that space, and a line ended by a newline in the input ends with a SPACE (U+0020), except the last line of a paragraph. Wrapping inside Japanese text, where there is no space, adds none. The trailing space is not visible, so the pages look the same.

> [!NOTE]
> Output from v0.13.x and earlier could make poppler-based viewers print `Mismatch between font type and embedded font file`. That was a symptom of a real conformance defect (W-2: CFF fonts embedded via `FontFile2`), **fixed in v0.14.0** — current output produces no such warning.

## Development

```bash
npm install
npm run build      # emits dist/
npm test           # vitest
npm run typecheck  # tsc --noEmit
```

Font-dependent tests activate when `TEST_FONT_PATH` points at a CJK font:

```bash
TEST_FONT_PATH=/path/to/NotoSansJP-Regular.otf npm test
```

## Known limitations

- **Inline styling**: bold/italic affect size and glyph text only, not typeface — a single font is embedded per document.
- **`.ttc` fonts** require extracting a single face (see above).
- **By default, `title` and the first body heading both become H1** (B-19). This satisfies PDF/UA 7.4.2 (start at H1, skip no levels) and passes veraPDF, but the heading is duplicated when the body repeats the title. Pass `drawTitle: false` to keep the title in the metadata only.
- **List `/Lbl` is not emitted** (B-18). Bullets and numbers are baked into the body text. ISO 32000-2 §14.8.4.8.2 makes `Lbl` a NOTE (`often include`), not a requirement, so this conforms — but regenerating from a read-back duplicates the markers.

> **Resolved**:
> - The subset name prefix (`ABCDEF+`) **is applied as of v0.14.0 (W-3)**. The earlier limitation stating otherwise no longer holds.
> - Underscores in `snake_case` being dropped (B-17) was **fixed on 2026-07-21** (ships in the next release). `_` emphasis now requires a non-intraword position and code spans are protected first, so non-ASCII identifiers such as `日本語_変数名` survive too.

## Roadmap

- [x] Editing Tier A wave 1 — metadata and page operations (v0.2.0)
- [x] Editing Tier A wave 2 — bookmarks and annotations (v0.4.0)
- [x] Tagged PDF / PDF/UA-1 — verified by veraPDF (v0.5.0)
- [x] Annotations nested in `Annot` tags on tagged output (v0.5.1)
- [x] Editing Tier B — file attachments, form filling/flattening, watermarks, page-number stamping (v0.6.0)
- [x] Code hygiene / family alignment — McpServer + Zod, structured errors, absolute-path enforcement, stdout guard, tool annotations, deterministic output (v0.7.0)
- [x] `tag_form_fields` — PDF/UA repair for forms in tagged PDFs, verified COMPLIANT by veraPDF (v0.8.0)
- [x] Tier C first milestone — signature-preserving incremental updates for `add_annotation`, verified by pdf-verify-mcp against a real CMS signature (v0.9.0)
- [x] Incremental updates extended to `set_metadata` / `add_bookmarks`, full trailer carry-over (§7.5.6), XMP kept in sync with Info (v0.10.0)
- [x] Incremental updates on tagged PDFs — generalised dirty tracking over the structure tree; `tag_form_fields` gains `preserveSignatures` (v0.11.0)
- [x] Incremental updates across every editing tool, and `ensure_tagged` — PDF/UA scaffold & repair (v0.12.0)
- [x] Page operations report and carry over document-level information; three shall violations found by re-auditing against ISO 32000-2 (v0.13.0)
- [ ] Carrying the structure tree through page operations (which also unlocks MarkInfo, conformance-declaring XMP, `/AcroForm` and merging attachments across inputs)
- [ ] Tier C remainder — `edit_text` (body text editing/reflow)
- [ ] Publish-pipeline skill (write → read back with pdf-reader → gate with pdf-verify)
- [ ] Images with alt text (`Figure` + `/Alt`)
- [ ] Automatic face extraction from `.ttc`
- [ ] Separate faces for headings and body (bold face embedding)
- [ ] Image embedding, headers/footers
- [ ] Tier C — signature-preserving incremental updates, body text editing, tag tree maintenance
- [ ] PDF/A conversion

## License

MIT © shuji-bonji
