# CLI reference for scripts and operators

**Language:** English | [简体中文](i18n/agent-usage.zh-CN.md) · [Documentation](README.md)

**Agent document workflows use MCP**; see [Agent integration](agent-integration.md). This reference retains CLI commands for scripts, service configuration, diagnostics and compatibility.

ShowAI's Node.js CLI and optional MCP server operate on the same project files as the desktop workbench. The CLI runs one command and exits; the desktop window can be closed and no Core daemon is required. It is built from `src/agent/cli.ts` and packaged at `dist-runtime/scripts/cli.mjs`, and included in the desktop application under `Resources/runtime/`. A Python Agent can invoke it with `subprocess` or an MCP client.

The local plugin with its stdio MCP launcher resolves the installed software from `agent-runtime.json` in the selected content directory, then verifies it with `runtime info --json`. Desktop startup records its bundled launch; standalone runtime users run `runtime register --json`.

In the examples below, `showai` means the **verified external command prefix**, for example `node /absolute/path/to/dist-runtime/scripts/cli.mjs`. Do not assume a global npm command exists. Standalone use requires Node.js 22.12+. Open **Settings → MCP → Local launch configuration** in the desktop App to copy the bundled executable, CLI path and environment.

For independent public rendering, HTTP MCP, OAuth and host-specific display, see [cross-host Agent integration](agent-integration.md). These capabilities share the same content model and authoring service; synchronization does not depend on inline display.

## Runtime command and tool index

The CLI index lists registered command and action names, including aliases. The MCP index shows what a default connection advertises through `tools/list`. A hosted HTTP tool can still require OAuth and project access to execute. Host adapters can add tools such as `card_present` when that connection supports page cards.

<!-- showai:runtime-index:start -->
<details>
<summary>Browse the CLI command registry</summary>

```text
boards read

catalog describe
catalog fork
catalog import
catalog list
catalog merge
catalog promote
catalog remove
catalog save

datasets apply
datasets create
datasets delete
datasets link
datasets list
datasets read
datasets transform

export

guide

import

importers list
importers remove
importers save

library activate
library archive
library cleanup
library cleanup-plan
library compact
library import
library imports
library init
library migrate
library policy
library rebuild-index
library stats
library verify
library verify-archive

mcp
mcp serve

pages apply
pages create
pages delete
pages deleted
pages diff
pages duplicate
pages list
pages pin
pages read
pages restore
pages save
pages unpin

projects bind
projects create
projects current
projects list

public describe
public list

publish list
publish prepare
publish register
publish verify

render

runtime info
runtime register

search

serve

sync account
sync attach
sync conflict
sync connect
sync dashboard
sync default
sync detach
sync disconnect
sync join
sync projects
sync resolve
sync retained
sync run
sync status
sync subscribe

template apply
template context
template export
template import
template instantiate
template save

workbench open-desktop
workbench url

workspace conflict
workspace conflicts
workspace merge
workspace recover-package
workspace resolve
```

</details>

<details>
<summary>Browse MCP tools by connection mode</summary>

```text
Local library · stdio (47)
board_read  catalog_describe  catalog_list  catalog_merge_preview
catalog_references  catalog_version  component_save  dataset_delete
dataset_read  dataset_write  draft_read  draft_remove  draft_write
library_search  organization_read  organization_update  page_apply
page_create  page_diff  page_export  page_merge_preview  page_merge_save
page_present  page_read  page_save  pages_list  project_context
project_create  project_resolve  project_sync  project_sync_status
projects_list  public_catalog_describe  public_catalog_list  publication_list
publication_prepare  render_document  show_component  show_component_close
show_component_read  show_component_update  showai_capabilities
template_apply  template_context  template_save  workspace_conflict
workspace_resolve

Bound project · stdio (44)
board_read  catalog_describe  catalog_list  catalog_merge_preview
catalog_references  catalog_version  component_save  dataset_delete
dataset_read  dataset_write  draft_read  draft_remove  draft_write
library_search  organization_read  organization_update  page_apply
page_create  page_diff  page_export  page_merge_preview  page_merge_save
page_present  page_read  page_save  pages_list  project_context  project_sync
project_sync_status  public_catalog_describe  public_catalog_list
publication_list  publication_prepare  render_document  show_component
show_component_close  show_component_read  show_component_update
showai_capabilities  template_apply  template_context  template_save
workspace_conflict  workspace_resolve

Public resources · stdio (8)
public_catalog_describe  public_catalog_list  render_document  show_component
show_component_close  show_component_read  show_component_update
showai_capabilities

Hosted HTTP · tool discovery (39)
board_read  catalog_describe  catalog_list  catalog_merge_preview
catalog_references  catalog_version  component_save  dataset_delete
dataset_read  dataset_write  draft_read  draft_remove  draft_write
library_search  organization_read  organization_update  page_apply
page_create  page_diff  page_export  page_merge_preview  page_merge_save
page_present  page_read  page_save  pages_list  presentation_source
project_context  project_create  projects_list  public_catalog_describe
public_catalog_list  publication_list  render_document  show_component
showai_capabilities  template_apply  template_context  template_save
```

</details>
<!-- showai:runtime-index:end -->

## Choose a usage path

In T3 Code, use the native MCP App on supported providers. A `t3-html` delivery returns a document for `html_preview` and `html_render`. A local `card_present` with `openIn:"desktop"` opens the original in the ShowAI app on click. When that library is already open, the page gets a new tab at the end of its window. For an explicit T3 Browser request use `workbench_page_url`. [Provider setup and delivery](agent-integration.md#t3-code)

The [use-showai entry skill](../plugins/showai/skills/use-showai/SKILL.md) explains the content model, runtime discovery, object ownership and which specialist skill to read for each task. Read it on first use or when those foundations are unclear. `show-document` handles concrete page creation and presentation; component and template workflows have their own skills. The [runtime reference](../plugins/showai/skills/use-showai/references/runtime.md) explains how to invoke the registered command. Detailed operation instructions come from the executable:

```sh
showai guide --json
showai guide workspace --json
showai guide catalog --json
```

Choose one topic for the current operation: `workspace`, `authoring`, `containers`, `whiteboard`, `document`, `catalog`, `templates`, `versions`, `export` or `publish`. `containers` explains recursive Page/Board roots, frames and views; `document` explains rich-text blocks inside regions and legacy v1 sources; it is only needed when authoring blocks directly. Catalog summaries and command receipts include a useful next step.

Every successful `--json` command returns `{ "ok": true, "data": ... }`. Failures return `{ "ok": false, "error": { "code", "message", "currentHash"? } }` and a nonzero exit code (`3` for page conflicts).

Only `import` and `datasets transform` support `--dry-run`. The CLI rejects unknown or unsupported options before opening the library. With `--json`, these errors use the same JSON format.

For file imports, preview conversion notes with `showai import PATH --project PROJECT --dry-run --json`. The import receipt keeps those notes in `plan.warnings`. Notion rows with the same title use exported page IDs or matching properties to identify their detail pages. Unresolved rows keep their data and their detail pages stay available separately. Word equations become editable inline or display formulas. Unsupported Office Math is preserved as XML with its location in the notes.

## Page and Board containers

New resources use artifact v3 and default to Page. Use `pages create --kind board` for a spatial workspace. `showai guide containers --json` describes recursive surfaces, parent-owned frames, per-surface views and drawing nodes. Content lives in the tree, frames in layout and saved views in surfaceViews. The project folder parentId differs from a content operation's container parentId.

Page and Board are native entries in the component catalog. Read `catalog describe page --view guide` or the Board equivalent. `component.insert` takes kind, data and optional parentId for both ordinary and native components; native insertion preserves the surface node and recursively remaps content and views. A stepper can carry its step content in the same insertion: each `steps[].blocks` entry is a `{kind, data}` component placed after that step's text. Native containers are customized through content/layout and templates.

`surface.create` inserts a Page or Board, and `surface.wrap` wraps an existing surface while preserving its identity and descendants. Block operations edit the tree; surface.layout.set changes frames; view and reading-order operations accept a surfaceId. Supply the current base hash and, for versioned libraries, the resource revision. surface.upgrade adapts older sources and the first managed save preserves original bytes and snapshots.

Template application preserves container kind. Add `--page PAGE --base-hash HASH --base-revision REVISION`, optionally `--parent SURFACE_ID`, to insert its root as a module. Every node, layout key and view reference is remapped together. Export selection may target any nested surface; it includes descendants and necessary ancestors.

## Select the current project

Storage defaults to `~/.showai`. `--home /absolute/library` specifies the content library directory; `SHOWAI_HOME` supplies that directory in the launch environment.

```sh
showai projects current --json
showai projects current --source-directory /absolute/host-project --json
showai projects current --project PROJECT --json
showai pages create --title "A research report" --json
```

**A user-specified project takes priority**. Otherwise `projects current` resolves or creates the ShowAI project for the host project directory. An explicit `--source-directory` is used exactly; without it, the CLI finds the nearest Git root above cwd, or uses cwd outside Git. Directories resolve to real absolute paths, so symbolic-link aliases share the same project. Different sessions in the same directory share one project, and concurrent first use creates only one. The response includes `home`, `project`, `sourceDirectory`, `resolution` and `created`.

Page, component, template and MCP commands use the same directory resolution when `--project` is omitted. Explicit `projects create` remains available for a requested independent project; subsequent commands select it with `--project`. Session bindings remain metadata and do not choose the default destination. An archived directory project produces a conflict instead of creating a replacement.

Ordinary research, comparison and report tasks default to **one resource Page**. Organize its chapters with regions, navigation, collapsible content and nested containers, and continue revisions in the same page. Create multiple resource pages for a requested website or separate documents. Displaying multiple excerpts does not create multiple stored pages.

## Discover resources, then request one view

For a chat visual, use show-visual and call `show_component({html})` with the HTML you authored. Pass an ordered array of up to five fragments for separate visuals. The runtime renders the fragments directly. Read the catalog only when the user explicitly requests existing ShowAI components. A known ID goes straight to its guide. Use `showai_capabilities({view:"presentation"})` when the host display is unknown.

To register a visual for reuse, recover the selected fragment from the source receipt, parameterize its business data through `window.showaiData`, and test the original and a different dataset against the same HTML and controls. Save the tested HTML as the package entry (for example, `visual.html`), with the original defaultData and the alternate example in manifest.examples. Each HTML entry uses the same sandbox in chat and after registration.

Read the full accessible catalog of names, descriptions, scenarios and one-line component signatures before inspecting individual resources:

```sh
showai catalog list --kind component --project PROJECT --json
showai catalog list --kind template --query research --project PROJECT --limit 5 --json
showai catalog describe chart --kind component --view guide --project PROJECT --json
showai catalog describe chart --kind component --view schema --project PROJECT --json
showai catalog describe chart --kind component --view examples --project PROJECT --json
```

### Catalog results

A list returns `{ items, total, limit, nextCursor, next }`. By default it returns all matching names, descriptions and scenarios, plus IDs, scopes and available revision identities for detail lookup. Each component entry also carries a one-line `signature` derived from its props schema: the data fields with their types, required fields first; nested structures collapse to `{…}` and trailing fields to `…` when the line would exceed 320 characters. Use it to judge fit and prepare data; field meanings, omission behavior and relation rules remain in the guide and parameters views. Omit query, limit and cursor for the complete accessible catalog. Component discovery with no scope returns all built-ins plus the selected project’s components (built-ins only when no project is selected). Use an explicit global, published or all scope to include shared components; template discovery retains its all-scope default. Preserve the returned scope/version/integrity when describing an entry so same-ID components remain unambiguous. Public catalog listing returns all public entries by default. Explicit limits from 1 to 50 opt into pagination; pass the returned cursor with the same limit, query and scope to continue. If the catalog changes, restart without a cursor. Catalog content enters Agent context when the tool is called, not automatically at session startup.

### Scope and exact versions

Lookup uses the selected project, then global and published libraries, with built-ins as fallback. Use `--scope project|global|published|builtin` and an exact `--version`/`--integrity` when selecting a particular revision. Discovery does not include default data, schemas, code, runtime HTML, or full template documents.

| View                | What is returned                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `summary` (default) | Identity and scope; component signature, purpose/scenarios/effects, or template scenarios          |
| `guide`             | Usage guidance, component node shape, or template content guide and related resources              |
| `schema`            | Component props schema, or the template-definition input shape                                     |
| `examples`          | Relevant examples and, for components, default data                                                |
| `dependencies`      | Exact dependencies and revision ancestry                                                           |
| `source`            | Explicit original component code or template definition                                            |
| `full`              | Descriptive metadata, schema/examples/dependencies; source and executable runtimes remain excluded |

For a custom component, source view returns its entry code and an index of files. Read one additional file or request the complete original package explicitly:

```sh
showai catalog describe value-slider --scope project --project PROJECT --view source --json
showai catalog describe value-slider --scope project --project PROJECT --view source --file index.tsx --json
showai catalog describe value-slider --scope project --project PROJECT --view source --file '*' --out component-source.json --json
```

Built-in renderer source is maintained in the ShowAI repository. Compiled-only imported components can render, but require their original source package before source editing or merging.

## Edit pages safely

Use `pages read --detail outline` to find block IDs. Each binding summary identifies its dataset and version. The default structured read switches to an outline when the page source and binding data together exceed 256 KiB. Request selected blocks or `--detail full` to read their values. Markdown output preserves nested numbering and manual line breaks.

```sh
showai pages create --project PROJECT --input page.showai.json --json
showai pages read PAGE --project PROJECT --json
showai pages diff PAGE --project PROJECT --since PREVIOUS_HASH --json
showai pages apply PAGE --project PROJECT --input operations.json --base-hash CURRENT_HASH --base-revision CURRENT_REVISION --json
showai pages save PAGE --project PROJECT --input revised.showai.json --base-hash CURRENT_HASH --base-revision CURRENT_REVISION --json
```

For `page_apply` and `page_save` on a versioned library, send the `hash` and `revision` from the same Page read as `baseHash` and `baseRevision`. File libraries accept the hash alone. A local stdio connection can complete an older hash-only request when its own successful `page_read` associated that Page and hash with a single revision. HTTP clients send both fields. The CLI can fill `--base-revision` from a retained read for `--base-hash`.

A hosted HTTP write with `synchronization.state` equal to `synced` returns the final saved Page. Use its `pageId`, `hash` and `revision` for the next edit. If the desktop and Agent changed the same field, `openUrl` opens the Agent's retained copy. Each entry in `retainedSyncConflicts` links to the originally edited Page through `originalOpenUrl` and lists both copies in `variants`. This also covers a desktop upload that arrived after the gateway's local save. Both `source` and `full` include the document at the returned ID.

Read before writing, retain stable block ids and inspect user changes against the retained read/draft baseline. On `CONFLICT`, read again and merge deliberately; do not reuse an old full-document replacement with a newer hash. The authoring guide gives operation shapes, while the document guide covers the JSON tree. An input path of `-` reads JSON from stdin.

`pages read PAGE --references to|from|both` (MCP `page_read` with `references`) adds the page's references: `to` lists the pages linking to it (backlinks), `from` the pages it links to, each with the block holding the reference, the target blocks and the surrounding text. Page links in text (including text inside components and steps), database page cells and component fields declared with a `page` parameter rule all count. In Markdown, a page mention is a page link `[Title](showai://project/PROJECT/page/PAGE)` and a component inside a line is `@[kind]{data}`, for example `@[date]{"date":"2026-11-20"}`.

Custom references are locked to exact version and integrity when pages are written. Importing an artifact's bundled or remotely verified runtimes installs them into the selected project and rebinds matching references there; it does not change shared libraries.

## Project versions, forks and merges

New authoring work belongs to a project. Global, published and built-in revisions are shared and immutable. Import or save a new project revision first:

```sh
showai catalog import --project PROJECT --input ./component-package --json
showai catalog save --project PROJECT --input component-source.json --json
```

A source input contains the original `manifest`, `schema`, `source`, optional `files` and `assets`; a response from `--view source --file '*' --out ...` can be used after editing its `source` object. Existing id/version content cannot be replaced. Increase the version for subsequent changes.

Catalog results provide exact refs with `kind`, `id`, `version`, `integrity`, `scope` and, for project revisions, `projectId`. Save a selected ref to a JSON file for these commands:

```sh
showai catalog fork --project PROJECT --input ref.json --id my-variant --version 1.0.0 --json
showai catalog promote --project PROJECT --input ref.json --to global --json
```

Promotion requires explicit `--to global`. It registers an immutable revision and its dependencies in the local shared library; it does not upload anything.

Three-way merge input contains exact `base`, `ours` and `theirs` refs. Preview is read-only and returns conflict paths by default. Save the full candidate to a file for review:

```sh
showai catalog merge preview --project PROJECT --input merge-input.json --out merge-preview.json --json
showai catalog merge resolve --project PROJECT --input resolved-merge.json --json
```

The resolution file contains the same refs, a new `version`, optional `id`, and `resolved` copied from the reviewed preview's editable package with conflicts resolved. `--view source` explicitly returns the complete preview to the caller. The result is a new project revision; no parent revision is overwritten.

## Basic components and code composition

The Markdown component (`text`) combines headings, paragraphs, lists, quotations, code blocks and dividers in one content string. Images (`image`) and tables (`table`) have dedicated components for their editing, layout and appearance features. Foldable content (`toggle`) and interactive/custom components use their own kinds. Each kind uses the same page node envelope:

````json
{
  "type": "widget",
  "attrs": {
    "kind": "text",
    "data": {
      "content": "## Main finding\n\nDescribe the evidence.\n\n> **Note:** check the inputs.\n\n```javascript\nconst result = input * 2;\n```\n\n---\n\n- Explain the result\n- Link supporting evidence",
      "format": "markdown",
      "color": "#30382e"
    }
  }
}
````

Request `--view schema` and `--view examples` for the selected kind. `--view source` returns an editable starting package for builtins as well as custom components. Choose your own manifest ID and version, edit the source or default data, then save to an explicit project. Appearance fields include color, background, alignment, padding, radius and, for text, font size. Image components support dimensions, fit, alt text and captions; simple tables use a string column array and rectangular rows of scalar cells.

Custom React components can compose builtins directly:

```tsx
import { Markdown, Image, Table } from "showai:components";

export default function Figure({ data, onChange, readOnly }) {
  return (
    <section>
      <Markdown
        data={data.text}
        readOnly={readOnly}
        onChange={(text) => onChange?.({ ...data, text })}
      />
      <Image
        data={data.image}
        readOnly={readOnly}
        onChange={(image) => onChange?.({ ...data, image })}
      />
      <Table
        data={data.table}
        readOnly={readOnly}
        onChange={(table) => onChange?.({ ...data, table })}
      />
    </section>
  );
}
```

Readers can hand a component's current exploration state to the conversation when the host provides `onContext`; the [artifact format](artifact-format.md#authoring-and-reading-behavior) describes the snapshot, limits and host behavior.

Components that handle scrolling or zoom can import `GestureBoundary` from `showai:components` and set `axes={["x"]}`, `["y"]`, `["zoom"]` or a combination. Claim only the input axes needed by that interaction.

The SDK also exports `Callout`, `Toggle`, `Divider`, `Code`, `Chart`, `Database`, `Metrics`, `Playground`, `Gallery`, and `Bookmark`. Package-local React modules can nest normally. To reuse an existing custom component, declare its exact component ref in `manifest.dependencies`, then import its default export from `showai:component/ID`. The child must have verified editable source available in the selected project or shared catalog. Pass `readOnly` and connect child `onChange` callbacks to the parent's data; each child validates its own schema. The parent schema should define the complete data it stores, including nested child data.

Composition is compiled into the parent's runtime and works in desktop, offline HTML and inline conversation exports. Global registration and publication preserve all exact dependency sources. Cycles, missing fingerprints, imports outside a package, and compositions deeper than 16 levels are rejected. Nesting is authored in code.

## Templates and composition

New reusable workflows use [template folders](template-bundles.md), with strict README metadata, guides listed in reading order and an optional component library. Scripts can use `template import`, `template export` and `template context`, which returns each selected template's README and every guide. The legacy definition/composition operations below remain supported.

A template can be saved from an existing page or from explicit metadata and composition:

```sh
showai template save --project PROJECT --page PAGE --name "Report structure" --version 1.0.0 --json
showai template save --project PROJECT --input template-definition.json --json
showai template apply TEMPLATE_ID --project PROJECT --version VERSION --title "My report" --json
```

A template definition includes `name`, `description`, optional `id`/`version`, `scenarios`, `contentGuide`, `related`, `examples`, and either `document` or `composition`. Query the template guide for usage and source view only when editing its definition.

The `create-template` skill can refine a concrete page before abstracting it, or save a template definition directly and apply it to a preview page. For direct creation, offer relevant natural-language usage prompts when the structure needs a choice, then implement the selected direction. Store these prompts in `examples.request` with a `name` and `steps`; use `contentGuide` for required materials, organization and optional sections. Both workflows validate an applied page. Reusable feedback creates a new template version; instance edits remain in the page. See [skill workflows](skills.md).

Composition parts are `{ "type": "content", "content": DOC_NODE }` or `{ "type": "template", "ref": EXACT_REF, "title": OPTIONAL_TITLE }`. The core locks references, checks the dependency graph, and expands composed templates when creating a page. `--view dependencies` exposes the pinned graph. Applying a template creates independent page and block identities.

## Deliver locally or prepare a publication

```sh
showai export --project PROJECT --page PAGE --format html --components bundled --out ./report.html --json
showai export --project PROJECT --page PAGE --format inline --components bundled --out ./report-inline.html --json
showai export --project PROJECT --page PAGE --blocks PROGRESS_BLOCK_ID --format inline --out ./progress-inline.html --overwrite --json
showai export --project PROJECT --format site --components remote --out ./site --json
```

Full-page export defaults to `--presentation spatial`. Use `--presentation reading` for a responsive document-style projection in reading order. Both full-page modes retain the same complete v3 editable source.

For partial visualization, pass `--blocks ID,ID` with html or inline. IDs identify page node instances (`attrs.id` from `pages read`), rather than catalog packages or children internal to component code. A selected region includes its descendants; multiple selections preserve page order and necessary ancestor containers without duplicates. Partial exports default to reading presentation and hide the page title. Explicit spatial presentation retains whiteboard positioning. Only selected content and its referenced runtimes enter the HTML and companion JSON. The stored page is unchanged; the partial JSON must not replace it. Site export rejects block selection.

Use `show_component` for temporary visuals. When the connection offers `card_present`, deliver one group of original-Page cards for the Pages successfully created or edited in the turn. Each card is clickable. Follow the host adapter for its side editor or link behavior. For an explicit request to read the Page or a particular block in chat, use `page_present`. With `blockIds`, the preview and `delivery.selection.html` and `delivery.selection.source` contain the selected blocks. Share those files for an excerpt. The existing `delivery.html` and `delivery.source` contain the full Page. When the card tool is unavailable, report the project and use an available reader, file, or original-Page link.

Scripts can export inline and use the host's actual display reference. This applies to standalone-page tasks as well. Codex plugins default to MCP Apps, which render the attached view without a visualize file reference. File-based previews remain an explicit fallback for hosts without MCP Apps. Open a preview for verification and optionally provide the full HTML link. Where the model writes the HTML itself (`SHOWAI_HOST_DISPLAY=model-html`, Claude Code), `page_present` and `render_document` return `conversation`: `mode: "compact"` carries `fragment` for the host's HTML tool, `too-large` asks for a second call with `blockIds` of one to three key blocks (also when embedded images put the page data over the conversation budget), and `unavailable` means the runtime has no CDN reader. See [conversation display](../plugins/showai/skills/use-showai/references/host-display.md). For focused revision results or automated progress updates, export the relevant stable block IDs. MCP `page_export` accepts the equivalent `blockIds` array.

Bundled is the default. The reader, content and exact custom runtimes travel together; raster images must be embedded for offline delivery. HTML and inline exports also save editable source JSON. A static site includes relative navigation, source files and shared reader assets, and is intended for HTTP/static hosting. Whole-project export omits archived pages. Each published Page keeps its own `<pageId>.html` bookmark. A Page named `index` uses `pages/<pageId>.html`. The site records its home in `showai-site.json` as `homePageId` and serves it at `index.html`. Overwriting an older site keeps its published home while that Page is included. If it is removed, the first remaining Page becomes home. Publishing one Page makes it the home of that site. Republishing a whole project after removing its last Page clears the old routes and leaves an empty home.

In the workbench, **Export site → Online site** links each component to its verified release when the version and fingerprint match. It bundles the remaining components with the pages that use them. Explicit remote component export through the CLI or MCP requires a verified release for every component.

### ShowAI workbench in Codex desktop

On supported Codex desktop installations, the ShowAI sidebar entry opens the project workbench. The ShowAI tab beside a chat opens the same Page and Board editor. In that editor, **Reference in Codex chat** attaches a versioned reference to a selection. Codex uses ShowAI MCP to read the referenced objects and checks their version before writing to the original page.

### Reader compilation and inline limits

HTML and inline export compile the selected page's native components and dependency closure from the software's fingerprinted reader archive. G2 exports include selected drawing functions and their required libraries; site export uses the union across pages and shares the reader. `runtime info.readerCompilation.mode` reports `page-dependencies` when this capability is installed; `prebuilt` means a legacy/template reader is in use. Explicit viewer templates remain supported.

Inline is a UTF-8 fragment for a host-supported visualization surface and its final emitted size must remain under 1 MB. It requires bundled components and compresses oversized reader code, styles and artifact losslessly before checking the limit. Full HTML file size does not determine inline size. Component packages and the companion source retain their full contents and identities. A terminal or generic MCP client does not acquire HTML display simply by connecting ShowAI. Desktop/ordinary HTML use component iframes; conversation inline mode uses the host's whole-page sandbox with per-component Shadow DOM styles.

When a full report exceeds the inline limit, show meaningful selected blocks or a few ordered excerpts and link the full HTML report. Keep one complete source page. If the host lacks conversation HTML rendering, deliver an available preview/file and state where the result is shown. Omit the default conversation preview only for an explicit save-only, file-only, panel-only or background request.

### Remote component delivery

Remote delivery uses previously verified **exact component locators** and requires network access when reading. The HTML does not silently choose a newer version. Prepare and register published files explicitly:

```sh
showai publish prepare --project PROJECT --input publication-refs.json --out ./publication --json
showai publish verify --project PROJECT --url MANIFEST_URL --json
showai publish list --limit 20 --json
```

The input is an exact-ref array or `{ "refs": [...] }`. `prepare` only writes local static files. Uploading them to a chosen host is a separate, explicitly requested operation. `verify` fetches the manifest and runtime bytes, validates them and registers the release in the local shared published library; `register` is an alias that performs the same verification. Pure-template releases are included in the publication list even when they have no component runtimes. These commands do not themselves upload a public website.

Existing exports require `--overwrite`. Project sources and shared catalog/publication metadata are protected against output-path aliases and symbolic links. The selected project's `exports/` subtree is an allowed destination.

## Install, update and connect

From the source repository:

```sh
npm run plugin:install
npm run plugin:update
```

These validate and install the local plugin with its stdio MCP launcher through official Codex commands, compare installed skill bytes and confirm it is enabled. The runtime is built and installed separately. The receipt is `artifacts/codex-plugin-install.json`. Refresh host capabilities using the supported host procedure, then start a new conversation and confirm the current tools and Skills. No desktop rebuild, Git pull, automatic uninstall or application restart is performed. See [the plugin README](../plugins/showai/README.md) for release bundles.

Claude Code uses the repository's marketplace after `npm run build`:

```sh
claude plugin marketplace add ./
claude plugin install showai@renaissance-mind
```

The plugin already provides a library MCP launcher. The following is an alternative manual, project-bound connection; avoid installing a duplicate connection for the same purpose:

```sh
codex mcp add showai-PROJECT -- node /absolute/path/ShowAI/dist-runtime/scripts/cli.mjs mcp --project PROJECT
claude mcp add --transport stdio --scope local showai-PROJECT -- node /absolute/path/ShowAI/dist-runtime/scripts/cli.mjs mcp --project PROJECT
```

Read the installed `use-showai` Skill; use `project_context`, `catalog_list` and view-aware `catalog_describe` for discovery. Page editing, project component/template creation, fork/merge and local publication preparation use the same operations as CLI. Project-bound MCP cannot promote to global, register a published release or write another project's catalog; use an explicit CLI or desktop action for shared-library changes. Protocol JSON uses stdout and diagnostics use stderr.

For a desktop installation without Node.js, use the launch configuration copied from Settings. On a standard macOS installation the executable can run the bundled CLI as follows:

```sh
ELECTRON_RUN_AS_NODE=1 "/Applications/ShowAI.app/Contents/MacOS/ShowAI" \
  "/Applications/ShowAI.app/Contents/Resources/runtime/scripts/cli.mjs" \
  projects list --json
```

Copy the configured `SHOWAI_HOME` too when the desktop application uses a non-default library. Other operating systems use the actual paths returned by Settings.

A Python Agent can invoke the same CLI directly:

```python
import json
import subprocess

result = subprocess.run(
    ["node", "/absolute/path/ShowAI/dist-runtime/scripts/cli.mjs", "guide", "catalog", "--json"],
    check=True, capture_output=True, text=True,
)
guide = json.loads(result.stdout)["data"]
```

### When the desktop App does not quit

A window that cannot close safely keeps the App open: a page or shared data whose changes can be neither saved nor kept in a local draft, an Agent message draft that cannot be stored, a part of the window that does not finish within 15 seconds, a window that does not answer within 20 seconds, or the person choosing Keep Editing. The App restores that window, brings it to the front, names the reasons in a dialog and logs them in `showai-main.log`. It also writes `quit-blocked.json` next to that log (macOS: `~/Library/Logs/ShowAI/`; an instance started with `SHOWAI_USER_DATA`: its `logs/` folder).

The file exists only while a window is held open and is removed when a later quit succeeds; ignore it when its `pid` no longer runs. It names the App (`pid`, `appVersion`, `sourceCommit`, `home`, `log`) and lists each held window with `title`, `trigger` (`quit` or `close`), `state` (`awaiting-decision` while the dialog is open, `kept-open` after Keep Editing) and `blockers`. A blocker has a stable `code` (`PAGE_NOT_RETAINED`, `DATASET_NOT_RETAINED`, `ASSISTANT_DRAFT_NOT_SAVED`, `LISTENER_TIMEOUT`, `LISTENER_FAILED`, `LISTENER_REFUSED` or `NO_REPLY`), its `source` in the window, the page or dataset IDs and title when known, and a `message`. The window also shows a notice for each affected page with a button to open it. Resolve the cause in that window; do not quit or end the App another way to get past it.

## Versioned libraries and recovery

New empty homes initialize versioned storage automatically. Existing file libraries require a reviewed `library import` and `library activate`, or `library migrate` in place; original files and old checkpoints remain retained. Old checkpoints have unknown original edit times, actors and order.

Keep `hash`, `revision` and stable node IDs from a full read. Supply both `--base-hash` and `--base-revision` for save/apply and template insertion. Use `--operation-id` only when retrying the same request; `--message` and `--group` describe purpose and continuous edits. Agent attribution uses the actual harness/session when available (including `CODEX_THREAD_ID`); missing provenance is explicitly unknown.

Page history browsing and version restoration are unavailable. `pages diff --since` needs a still-retained read/draft baseline; otherwise it returns `MISSING_BASELINE`. `workspace merge` compares an active draft baseline with current content. `workspace conflicts` lists retained external edits for explicit resolution. `search --query` searches current bodies, nested containers, component/template descriptions and sources. Reading and export generate HTML using the installed renderer.

`workspace conflicts` discovers external files. `workspace recover-package CONFLICT_ID --project PROJECT` retains edited source/schema/assets as an editable draft and restores the immutable package projection. Repair the draft and publish a new version. `library stats/compact/cleanup-plan/cleanup/rebuild-index/archive/verify-archive/policy` exposes space accounting and verified maintenance; cleanup protects current content, original archives and recovery drafts.

## Versioned component documentation

Project context includes the full compact component index and its revision for both page and component tasks. A caller already retaining that complete index may pass `knownCatalogRevision`; an `unchanged` receipt omits repeated items and instructs the caller to reuse the previous index. Without the previous full index, omit this parameter. Component lists show one recommended revision per ID and scope; use `--versions all` for available component versions. Page references remain pinned. Each entry discloses reuse (`general`, `domain`, `content-specific`, or `unclassified`) and documentation status.

`catalog describe --view guide` provides the authored use contract, schema and a compact example. Large example payloads return an explicit examples-view reference. `--view development` returns the implementation guide without code; source remains explicit. Read `guide catalog` for the exact `manifest.documentation` schema. New MCP authoring requires this contract; legacy package imports remain readable and visibly unclassified until a new documented revision is created.

The workbench component dialog displays the same use and development guides and saves documentation with customized versions. Documentation validation checks its structure and example references; actual rendering, interaction and independent Agent understanding require separate verification.

## Measure rendered layout

Use `page_read` with `view:"image"`, `capture:"viewport"`, and `viewport:{width:1440,height:900}` for an exact window capture. Omitted `capture` keeps the existing `full` behavior, which may enlarge the browser for long content. The returned `capture` records both viewport sizes and whether expansion occurred.

Add `inspect:{layout:true,blockIds:["figure","explanation"]}` to measure targets in their existing layout. Unlike top-level `blockIds`, this does not extract the blocks. `scrollToBlockId:"figure"` scrolls to a rendered block without expanding hidden steps. `layout.blocks` returns viewport-relative CSS rectangles, clipped visible rectangles/fractions, height-to-viewport ratios, and client/scroll extents with overflow modes. Inspection happens at the requested viewport before full capture expansion. Missing/unmounted blocks are `not-rendered`. The default list is bounded at 200 owners (`total`, `truncated`); explicit targets allow up to 100 IDs. Geometry does not assess aesthetics, sibling occlusion, raster text or iframe internals.

CLI: `showai pages read PAGE --project PROJECT --view image --capture viewport --width 1440 --height 900 --scroll-to-block BLOCK --state inspect.json --json`, where `inspect.json` contains `{"inspect":{"layout":true,"blockIds":["BLOCK"]}}`. Both image and HTML reads support inspection. With `out`, MCP receipts keep capture/layout and the complete `.read.json` is available through metadataPath. Compare the same viewport/anchor before and after edits; preserve the normal hash/revision conflict checks.

## Optional live conversation updates

Codex plugins declare `SHOWAI_HOST_DISPLAY=mcp-app`. `show_component` with `delivery:"auto"` uses the native view; for explicitly selected catalog components add `live:true` when data arrives in batches. Show the first valid batch immediately, then update the same view. Complete small tasks in one call. Saved Page authoring remains unchanged. Older installations that declare `codex-visualize` can explicitly select `delivery:"mcp-app"` in a supported Codex host; the legacy declaration still selects file delivery.

Page authoring uses page_create, page_apply and page_save. The host adapter selects the saved-Page delivery. A conversation can instead opt into one persistent MCP Apps view with `show_component({kind,data,live:true,delivery:"mcp-app"})`. Inspect `showai_capabilities.presentation.liveUpdates` and verify that the host advertises `serverTools`; a file-fragment display alone is insufficient. Current live handles belong to one local MCP connection, expire after 30 minutes of inactivity and do not survive reconnects. Limits are 32 views and 16 MiB of source per view.

Keep `live.viewId`, `live.revision` and `blocks[].id` from the receipt. Send `show_component_update({viewId,operationId,baseRevision,operations,complete?})` using the same stable-node operations as page_apply. Each batch must produce valid component data; related fields belong in the same batch. Invalid batches leave the old content and revision intact. Retrying the latest identical operation returns the existing receipt. On CONFLICT, read and compare the current source rather than blindly changing the baseline. `complete:true` finalizes the view, including with an empty operations array.

`show_component_read({viewId,source:true})` returns the latest portable artifact. Save its document and components through normal project authoring; save returned componentSources through component_save first to preserve editable source and reference the returned exact versions. Reader exploration state is separate. `show_component_close({viewId})` releases only the temporary view. The reader retrieves changes itself and updates the mounted components without starting model turns. One-shot calls, saved pages and their export format remain compatible. HTTP, image, compact and fragment-file deliveries continue to use complete results.


## Component capabilities and composition

Before binding a component object, read `showai_capabilities.componentRuntime` and `catalog_describe` with `view:"contract"`. The latter returns the same versioned declaration used by the compiler and reader. It labels undeclared packages `legacy`; do not infer an event from a clickable picture. To enumerate real page objects pass `instance:{pageId,blockId}` with the exact selected component revision. `objectOffset` and `objectLimit` page the result, including objects backed by shared data.

Use `showai catalog describe ID --view contract --project PROJECT --page PAGE --block BLOCK --json` from the CLI. A default query describes objects in defaultData, not the current page. New component manifests declare contract version 1; read the installed create-component Skill and its bundled component format's `runtimeContractSchema` before authoring entities, events, content slots or actions. Edit data through existing Page operations, keep stable business IDs, and update references only through the declared content/ref rules. Component versions remain immutable; upgrading an event contract may require updating its parent bindings in the same Page change. Old components and pages keep their original compiled packages and legacy adapters.
