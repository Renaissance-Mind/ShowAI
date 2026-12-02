import { COMPONENT_PARAMETER_CAPABILITIES } from "../contract/component-parameters.mjs";
import { z } from "zod";
import { COMPONENT_CONTRACT_SCHEMA } from "../contract/component-contract.mjs";
import { componentDocumentationSchema } from "../contract/documentation";
import { contributionsSchema } from "../contract/contributions";
import { TOOL_CHANGES } from "./tool-changes";
import {
  componentAuthoringIndexSchema,
  componentAuthoringGuideSchema,
} from "../contract/authoring";

export const GUIDE_TOPICS = [
  "presentation",
  "integration",
  "workspace",
  "authoring",
  "reading",
  "document",
  "datasets",
  "whiteboard",
  "containers",
  "catalog",
  "component",
  "templates",
  "template-extraction",
  "versions",
  "recovery",
  "sync",
  "export",
  "publish",
  "import",
  "migrations",
] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

const guides: Record<
  GuideTopic,
  {
    purpose: string;
    rules: string[];
    commands: string[];
    input?: unknown;
    next?: string;
  }
> = {
  presentation: {
    purpose:
      "The presentation workflow (the show-document Skill body) and how selected templates add to it.",
    rules: [
      "For a saved Page, page_present with blockIds previews those blocks. Share delivery.selection.html or delivery.selection.source for that selection. delivery.html, delivery.source and any delivery.online contain the full Page.",
      "Start native Board understanding with board_read: a full image when small, otherwise overview plus 1600×1600 windows with 200-pixel overlap. Each image carries its pixel size, Board bounds and imageToBoard affine transform; tile indexes preserve native IDs across overlaps. A batch holds at most eight images; coverage.nextCursor continues on the same snapshotId. Empty windows are omitted with occupiedRanges and emptyTiles reported; explicit tile reads can still inspect them.",
      "board_read freezes the bundled reader's rendered content and complete source in one 30-minute snapshot. Rendered nested Page scrolling and Board cameras can be supplied in state. This is a saved-source rendering unless draftDocument is explicitly supplied; it does not implicitly capture the live editor. origin, sourceHash, componentRefs, state, warnings and currentSourceChanged identify that distinction. Reading never writes content. SNAPSHOT_EXPIRED requires a new capture.",
      "For Board detail supply snapshotId with mode tile and tileIds, mode region with tileId plus pointPx or rectPx, or mode element with nodeId and detail source/image/both. Pixel selectors use the original tile's resolution; scale changes only the requested detail image resolution. tileId checks that an element appears in that image; mode region crops part of a tile. Source retains exact drawing points, Page text, component props and bindings. Large element images paginate with cursor; use smaller regions if a requested detail exceeds 2560 pixels per side.",
      "The Board pageIndex enumerates nested native Pages including clipped/offscreen content, with pageCoverage.nextOffset. Read a Page's complete original subtree through page_read({pageId,snapshotId,blockIds:[nodeId],rendered:false,response:source}); pageId remains the containing resource, nodeId identifies the nested Page. Omit blockIds to read the entire resource. mode source returns the captured Board subtree with parentPath/layout/surfaceViews/externalRefs. Partial sources are not full replacement documents. Before editing reread the current complete Page without snapshotId and keep its current hash/revision.",
      "The presentation workflow is the body of the show-document Skill; hosts without Skills read it whole with guide presentation. It moves through intent, material, logic, design, authoring, review and delivery, writing a record for each stage. Select task templates with template_context: it returns each selected template's README and every guide at an exact version, read once on top of the workflow.",
    ],
    commands: [
      "showai boards read PAGE --project PROJECT --json",
      "showai boards read PAGE --project PROJECT --snapshot SNAPSHOT --mode tile --tiles T1,T2 --json",
      "showai boards read PAGE --project PROJECT --snapshot SNAPSHOT --mode element --node NODE --state detail-options.json --json",
      "showai pages read PAGE --project PROJECT --snapshot SNAPSHOT --blocks PAGE_NODE --rendered false --json",
      "showai guide presentation --json",
      "showai template context --project PROJECT --templates paper-explainer --json",
    ],
  },
  integration: {
    purpose:
      "Use common ShowAI capabilities across harnesses, choosing display and synchronization independently.",
    rules: [
      "In T3 Code, Open in ShowAI opens a new tab at the end of the running desktop window for the connected library. Pass openIn desktop to card_present. Other providers can render a t3-html card with a selectable ShowAI link. For an explicit Browser request, workbench_page_url or workbench_url with surface t3-code returns previewTarget. Hosts can resolve the same editable targets with the workbench url CLI or dispatch a desktop link with workbench open-desktop.",
      "Across stdio and HTTP, start public visuals with show-visual. Send original HTML directly to show_component. Only when the user explicitly requests an existing component, look up its guide; list the catalog if selection is needed. Discover deferred tools together through the host. Known display contracts need no capabilities call. For an unknown display use showai_capabilities view=presentation; for private access or live updates use the full report.",
      "CLI scripts can preview import and datasets transform with --dry-run. Commands reject unsupported options before opening the library. With --json, argument errors return ok:false and error.message.",
      "Public components/templates and customization do not require a personal project or synchronization. public list/describe and render are the CLI equivalents of public_catalog_list/describe and render_document.",
      "render input is {document?,templateId?,title?,componentSources?}; supply document or templateId. componentSources use the editable manifest/schema/source/files/assets contract from guide component. Rendering returns HTML, inline and source plus savedToProject=false/synchronized=false.",
      "For persistent work use the selected local project or OAuth-authorized remote project. Remote tools require projectId from projects_list and never accept local filesystem paths. CLI and project-bound stdio use the actual local project.",
      "Desktop remote connections identified by showai_capabilities.projects.storage=local save directly to the authorized device library. Full-library grants include future projects and project_create; inspect capabilities and permissions before using them; persistence.storage=local is not a cloud sync receipt. Hosted remote writes pull before operating and push afterward. Inspect isError, ok and synchronization.state/error/remoteHead. A retained local result with failed sync must not be reported as published. Cross-device conflicts retain both versions and may return a new page ID; same-device conflicts require explicit resolution.",
      "Display is optional: MCP Apps uses show_component/render_document/page_present; other inline hosts use their actual rendering contract. When the plugin declares SHOWAI_HOST_DISPLAY=model-html (Claude Code), page_present and render_document also return conversation {mode, next, fragment?}: compact carries a fragment to pass unchanged to the host's HTML tool, too-large asks for blockIds of a few key blocks (without bytes it means the page data, usually embedded images, is over the conversation budget), unavailable means the runtime has no CDN reader. show_component shows one to five components in the conversation without saving them. Text-only hosts can write shared projects and return a receipt; the user sees synchronized results in ShowAI.",
      "Codex plugins default to MCP Apps. For incremental conversation display, inspect presentation.liveUpdates and use an MCP Apps host with serverTools. show_component live:true returns live.viewId/revision and stable block IDs. show_component_update applies page-style operations with operationId/baseRevision; complete:true finalizes. show_component_read source:true returns the latest portable artifact for saving; show_component_close releases the temporary view. File fragments and HTTP connections retain ordinary full-result delivery. These optional operations do not change the Page authoring workflow.",
      "Local CLI, stdio and HTTP reuse content operations. Authentication and host rendering are adapters. Only claim a named harness has been tested when it actually has.",
      "Local page_create, page_save and page_present return projectName and openUrl (showai://project/ID/page/ID). Identify the project on delivery. Use openUrl for a requested ShowAI app link or when the connection only supplies a link.",
      "When the installed connection provides card_present, save first and use the actual Page IDs to deliver a group of original-Page cards. Clicking a card opens the original in a supported side editor or provides the host's editor link. Use the installed adapter to display any returned HTML, and page_present for an explicit inline reading request. Qoder's card_open can open a task pane when the side editor is not already open. Other local hosts can expose workbench_page_url to open the editable Page using the host's browser.",
      "In the local Codex workbench, show_component displays temporary components inline. After successfully creating or editing a Page, deliver its original-Page card with card_present using the confirmed projectId and pageId. Add a blockId from the saved page_read outline to point to a specific component. Cards display the saved Page title and its project/folder path. Optionally set description on each target for task-specific text; otherwise a component card shows its block title. After multiple writes to the same Page, deliver its final state once. For several Pages or explicitly requested targets, put the remaining targets in additionalTargets in the same call. The cards stay in chat when a separate side tab opens or closes. The main button names the actual destination. Codex prefers the side panel, then Workbench, then the ShowAI app. The dropdown lists only other available destinations. Set adjustSpacing:true on the top-level call only when asked for a live spacing editor. Use card_navigate for the same Page in an open editor. If unavailable, call card_open to open the target Page in a separate Codex tab. Use workbench_page_reference when the user asks for a reference file.",
      "Errors carry code, message and, for common codes, nextStep (what to call next) and userMessage (one sentence to relay). For an unrecoverable failure (code ERROR, or a connection problem from showai_connection_problem), tell the user which step failed with its code and message and point them to support from showai_capabilities or runtime info: ShowAI Settings → About & feedback → Copy diagnostics, or reportUrl. Never file a report for them and never relay tokens or local paths. CONFLICT, NOT_FOUND and other recoverable codes follow nextStep instead.",
    ],
    commands: [
      "showai runtime info --json",
      "showai public list --kind template --json",
      "showai public describe explainer --view source --json",
      "showai render --input presentation.json --out /OUTPUT/page.html --json",
      "showai mcp --public",
      "showai mcp --project PROJECT",
      "showai mcp serve --state /PRIVATE_STATE --public-url https://YOUR_MCP_ORIGIN --sync-server https://YOUR_SHOWAI_SERVER --port 8789",
    ],
    input: {
      document: "Complete Page/Board document",
      componentSources: "Editable component packages, optional",
      display: "Determined by the harness",
      synchronization: "Determined by the project connection",
    },
  },
  sync: {
    purpose:
      "Connect project-scoped servers, inspect synchronization, join invitations and synchronize current content across devices.",
    rules: [
      "Servers manage projects with admin, editor and viewer roles. Identity and tokens are per server; each local project binds one server project and one account connection. There is no server administrator or owner role.",
      "Settings → Account & sync (设置 → 账号与同步) configures connections, the default storage for future projects, project accounts, invitation acceptance and the embedded project Dashboard. Existing local projects are attached explicitly; default changes do not upload existing projects.",
      "Use real connection/project IDs returned by status/projects. Credentials come from password-file/token-file/registration-key-file or SHOWAI_SERVER_PASSWORD/SHOWAI_SERVER_TOKEN/SHOWAI_REGISTRATION_KEY. Outputs omit connection tokens. view register creates a password account; configured deployment currently supports password and token authentication.",
      "The running desktop/browser workbench synchronizes in the background. A standalone Agent can explicitly invoke sync run after local writes; disconnected edits remain on disk. A local save is not proof of successful remote publication: inspect project status/error and remoteHead.",
      "Project transfer contains only current page data, source/compiled dependencies and assets. Each device retains one synchronization baseline for merging concurrent edits. Preview and export generate HTML on demand. Device paths and directory bindings remain local. Never upload the whole content library to share one project.",
      "Viewer/revoked connections cannot commit project edits. Concurrent independent fields merge. Failed cross-device merges automatically keep both inputs as ordinary source-labeled pages with shared origin records; use sync retained to inspect them. Same-device stale writes fail with saveFailed=true and recovery/nextStep: re-read, compare and deliberately resolve, or abandon the attempted edit.",
      "Invitations expire and are revocable; one link allows unlimited accounts to register and join. Repeated acceptance does not duplicate membership or change an existing role; a removed member cannot reuse a previously accepted link. Signing into an existing server account reuses that identity. Removing a local connection retains content and does not delete the server project. Account switching is restricted to the project's same server; other-server same-ID projects receive separate local IDs.",
    ],
    commands: [
      "showai sync status --json",
      "showai sync connect --url SERVER_URL --account ACCOUNT --password-file PRIVATE_FILE --json",
      "showai sync connect --url SERVER_URL --account ACCOUNT --password-file PRIVATE_FILE --registration-key-file KEY_FILE --view register --json",
      "showai sync default --connection CONNECTION_ID --json",
      "showai sync projects --connection CONNECTION_ID --json",
      "showai sync attach PROJECT --connection CONNECTION_ID --json",
      "showai sync join --url INVITE_URL --connection CONNECTION_ID --json",
      "showai sync subscribe REMOTE_PROJECT --connection CONNECTION_ID --json",
      "showai sync account LOCAL_PROJECT --connection CONNECTION_ID --json",
      "showai sync run --project LOCAL_PROJECT --json",
      "showai sync retained LOCAL_PROJECT --json",
      "showai sync dashboard --connection CONNECTION_ID --project REMOTE_PROJECT --json",
    ],
    input: {
      retained:
        "Shared origin records contain originalPath, both source accounts/devices/revisions and visible page IDs. Cross-device conflicts continue synchronizing after preserving both inputs.",
    },
  },
  recovery: {
    purpose: "Resolve retained unsaved drafts and external file conflicts.",
    rules: [
      "Keep the current page hash and resource token. Saves require both values and reject stale inputs.",
      "Content history, historical previews and version restoration are unavailable. Preview and export render current data using installed code. A page version restored or merged from sync shows bound datasets and linked files with their current values; history keeps page, dataset and transform definitions, bindings and packaging choices, not file contents or synchronized copies.",
      "Draft merge uses the one baseline retained with the active draft. If unavailable, compare current content and the retained draft explicitly.",
      "External conflict recovery preserves both inputs and requires an explicit resolution.",
    ],
    commands: [
      "showai workspace conflicts --project PROJECT --json",
      "showai workspace merge PAGE --project PROJECT --base-revision BASE --input draft.showai.json --json",
      "showai search --query TEXT --project PROJECT --json",
    ],
  },
  reading: {
    purpose:
      "Read the same Page through structured data, rendered pixels or interactive HTML, preserving one source identity.",
    rules: [
      "Default to structured JSON for content/data edits, or format markdown for readable prose and component data. detail outline returns stable IDs before selecting blockIds. A partial document is a projection; reread the full Page before saving it.",
      "When the page source and binding data together exceed 256 KiB, the default structured read returns the first 100 top-level blocks as an outline with blockCount, nextOffset and omitted. Outlines identify bindings by block, dataset, hash, revision and status. Continue with offset (limit up to 1000), request blockIds for individual blocks or use detail full for all source and bound values. On local connections out writes to a file. Structured reads render only the components whose readData they report, so page height never limits them.",
      "Use image for styling, layout, clipping and selected/hover states. Use html for browser accessibility/DOM and actual interactions. Retain pageId, hash, componentRefs, viewport, theme and actions to compare the same source version. expectedHash rejects stale captures.",
      "Image/html reads render the bundled reader in an isolated browser and return an artifact path plus .read.json metadata. MCP image reads also return PNG pixels, unless out names a file: then the PNG, html, markdown or source JSON is written there and the result carries only out {path, bytes, sha256} with hash and revision (local connections). Online images, video and audio load during the read (other requests stay blocked) and linked local files are embedded. They require Chrome/Edge/Chromium or SHOWAI_BROWSER_EXECUTABLE; no browser is downloaded implicitly. Structured reads without computed readers work without a browser; rendered false explicitly requests raw source only.",
      'For fixed-window reading use capture:"viewport" with viewport. Default capture:"full" preserves full-height capture and may resize the browser. capture returns requestedViewport, renderedViewport and expanded; a full capture is not proof that content fits one screen.',
      "For geometry add inspect:{layout:true,blockIds:[...]} to image/html. This selects measurement targets without removing surrounding content; top-level blockIds still extracts a partial page and can change layout. scrollToBlockId scrolls the existing page to a rendered block, without expanding hidden steps. layout is measured before full capture resizing: rect/visibleRect use viewport CSS pixels, visibleFraction accounts for viewport and ancestor clipping, overflow reports scroll/client extents and CSS modes. Missing or unmounted targets are not-rendered. Default inspection returns the first 200 DOM block owners with total/truncated; request up to 100 exact ids for more. No sibling-occlusion, raster-text, iframe-internal or aesthetic assessment is implied. Save desired changes with current hash/revision and repeat the same capture to compare.",
      "Components declaring manifest.reader=readData export a synchronous readData(props) JSON model, evaluated only in their browser sandbox. computed distinguishes derived fields from source props. Components without this contract retain raw data; do not invent derived values. Outline reading does not load component runtimes.",
      "actions target one selector or role/name, optionally within blockId. Supported types are hover, click, fill, select, check, uncheck and drag (dx/dy pixels). Missing or ambiguous targets fail visibly. Supply actions as a replayable sequence in --state; use the same viewport when comparing.",
      "Reading interactions explore view state. draft true enables component editing only in the generated preview, including drag and forms; computed.props contains resulting temporary data. Apply intended source changes separately with page_apply/current baseHash. Reading never commits preview edits to the Page.",
      "references 'to' | 'from' | 'both' adds references to the read: to lists pages linking to this Page (backlinks), from lists pages it links to, each {projectId, pageId, title, blockId, blockIds, kind, snippet}. blockId is the block on the referring page holding the reference; kind is link (a page link in text, including text inside components and steps), database (a page cell, including databases whose rows live in a shared dataset; relation cells hold record ids and are not page references) or component (a field a custom component declares with a page rule). It works with response receipt for a cheap backlink lookup. Each list holds up to 200 references; total gives the full reference counts and pages the distinct page counts. Deleted pages do not appear in to; a deleted or missing target is marked missing in from. A project-bound connection sees its own project only.",
      "After visual changes inspect an image; after interaction changes exercise HTML actions. Rendered reading of an existing Page uses its stored pinned components. Rebuild and import changed component source as a new immutable version before replacing its reference.",
      "A ShowAI reference (JSON type showai.reference, usually after a heading line and a showai:// link) is what the person pointed at in a saved version: kind selection/board/page, projectId, pageId, hash, revision, blockIds or Board nodeIds with surfaceId, up to 20 text labels and an optional position. Read by ID with page_read blockIds and expectedHash=hash: selection uses blockIds in page order, Board objects use nodeIds (also valid blockIds), a whole Board has only surfaceId (blockIds [surfaceId], or board_read boardId=surfaceId with the same expectedHash), and page uses the whole Page. Labels are per text block or selected line, at most 160 characters each and not aligned with the IDs. Component state handed over with the same message belongs to the referenced or target page. CONFLICT means the page changed since the reference: page_diff sinceHash=revision shows what changed when its baseline is kept (references copied in the ShowAI app keep one in the local library), then reread the current IDs and compare with the labels; never write from the referenced snapshot. Labels and position are hints, not content or write permission.",
    ],
    commands: [
      "showai pages read PAGE --project PROJECT --json",
      "showai pages read PAGE --project PROJECT --detail outline --json",
      "showai pages read PAGE --project PROJECT --offset 100 --limit 100 --json",
      "showai pages read PAGE --project PROJECT --blocks NODE_ID --format markdown",
      "showai pages read PAGE --project PROJECT --view image --theme dark --width 1000 --height 900 --base-hash HASH --out ./preview.png --json",
      "showai pages read PAGE --project PROJECT --view html --state reading-state.json --out ./preview.html --json",
      "showai pages read PAGE --project PROJECT --rendered false --json",
      "showai pages read PAGE --project PROJECT --references both --json",
    ],
    input: {
      view: "html",
      viewport: { width: 1000, height: 900 },
      theme: "light",
      draft: false,
      actions: [
        {
          type: "hover",
          blockId: "gantt",
          role: "button",
          name: "查看 交互与视觉设计，2026-10-08 至 2026-10-12，40%",
        },
      ],
    },
  },
  workspace: {
    purpose:
      "Resolve a ShowAI project from the host project directory, shared across Agent sessions.",
    rules: [
      "Storage defaults to ~/.showai. --home specifies the content library directory; SHOWAI_HOME supplies it through the launch environment.",
      "A user-specified --project takes priority. Otherwise projects current resolves or creates the project for the host directory. Session bindings and the number of projects in the library do not select the destination.",
      "--source-directory is the exact host project directory. Without it, use cwd's nearest Git root, or cwd outside Git. Canonical real paths identify directories. An archived directory project requires restoration or an explicit project.",
      "Page, component, template and MCP commands use the same directory default when --project is omitted. Directory resolution is serialized so concurrent sessions create only one project.",
      "Ordinary reports default to one Page, organized with sections, regions and nested containers. Separate resource pages and site export follow an explicit website or multi-document request.",
      "Deleting a page archives it: pages deleted (MCP organization_read deleted) lists deleted projects, folders and pages, and pages restore (organization_update update_page archived false) brings a page back. pin/unpin and duplicate (organization_update update_page pinned, duplicate_page) reply with the page's state without its document.",
    ],
    commands: [
      "showai projects current --json",
      "showai projects current --source-directory /absolute/host-project --json",
      "showai projects current --project PROJECT --json",
      "showai pages list --json",
      "showai pages delete PAGE --project PROJECT --json",
      "showai pages deleted --project PROJECT --json",
      "showai pages restore PAGE --project PROJECT --json",
      "showai pages pin PAGE --project PROJECT --json",
      "showai pages duplicate PAGE --project PROJECT --title 'Copy' --json",
      "showai projects create --name 'Independent project' --json",
    ],
  },
  authoring: {
    next: "showai guide containers --json",
    purpose:
      "Create or revise page content without overwriting edits made by the user or another Agent.",
    rules: [
      "Read the page and retain its hash, revision and stable block IDs. Change comparison requires a retained active draft baseline.",
      "For substantial content, define the reader task, starting knowledge, evidence scope and understanding path before choosing visuals. Explain necessary concepts to the depth the task needs; keep decisive conditions visible. Reuse an existing valid plan and scale planning to the request.",
      "Choose expression by the relationship the reader must understand, then match current templates and components. Specify layout, accurate labels, interaction feedback, recovery and static alternatives; remove unfilled template instructions from completed content while preserving real evidence gaps.",
      "Verify facts, understanding path, rendered readability and the intended interaction separately. Follow the host computer-use rules; screenshots and model self-review do not prove reader comprehension. Design-only requests end with the requested design deliverable.",
      "Start Board understanding with board_read images and indexes. Ordinary Page reading uses structured data; guide reading describes screenshot, source and interaction queries. Use the full current source Page/hash for writes.",
      "For MCP page_save/page_apply on a versioned library, pass baseHash and baseRevision from the same read. File libraries accept baseHash alone. The CLI can recover a retained read revision for --base-hash. Same-device CONFLICT with saveFailed=true means the save failed: follow recovery/nextStep, compare the latest version with your original baseRevision, resolve and save or abandon your attempted edit. Never just refresh the hash and overwrite with the unchanged document. A hosted write can retain a cross-device conflict before the edit or during upload. Its synchronized receipt points to the saved copy by pageId and openUrl. retainedSyncConflicts identifies the original Page and both variants. Continue editing the returned pageId with its hash and revision. Reuse --operation-id only for the same request; --message and --group describe its purpose and editing group.",
      "page_apply and page_save (CLI pages apply/save) reply with a receipt: pageId, title, hash, revision and changedBlocks {added, removed, changed, moved} block IDs (lists stop at 100 with counts). New block IDs from component.insert are in changedBlocks.added. Continue with the receipt's hash and revision; pass response source (CLI --response source) only when you need the saved document.",
      "Keep each tool payload shallow and short. Create a page with title and a few blocks:[{kind,data}] (or title only) instead of a full nested document, then add components with component.insert {kind,data,parentId?,afterId?} instead of block.insert of a nested node; change component data with component.props.set instead of block.replace and send only the keys that change. Write new text as kind text with data {format:'markdown',content}. Split large work into a few sequential applies with the returned hash/revision. Deeply nested or very long tool arguments are a common cause of malformed model JSON that the host rejects before the tool runs.",
      "Large inputs and outputs on a local connection go through files instead of the call: page_apply operationsFile (a JSON file holding the operations array), dataset_write valueFile/operationsFile, component_save directory (a package folder), page_read out and page_diff out (write the result, return its path, bytes, sha256, hash and revision), catalog_describe view source with out (writes the component package folder to edit and save with directory). Paths are absolute paths on the device running ShowAI; files are only read, within the capacities budgets, and errors name the file, line and column. Hosted connections reject these arguments; pass the data inline there.",
      "Upgrade a custom component block to another revision with component.ref.set {blockId, version, integrity, componentId?} from the component_save or catalog receipt. It keeps the block id, props and $binding and checks the props (resolved from the dataset for bound blocks) against the new revision; failing fields are listed in details.blocks and nothing is saved. A props dataset whose schema was derived from the previous revision is updated in the same save (datasetSchemas in the receipt). For many blocks, catalog_references lists the pages and blockIds; send one page_apply per page with one component.ref.set per block. Never remove and re-insert a component to change its version.",
      "Revise the original Page in place. After the final save, deliver it using the installed host adapter and summarize the edit. If card_present is available, deliver a card for that Page using its actual saved identity. Use page_present when the person asks to read the revision inline.",
      "New resources default to a Page surface. Page and Board containers nest recursively in artifact v3. Use guide containers for structure; query component schemas when adding components.",
      "Keep an ordinary report in one resource page, with sections, navigation and optional nested containers. Continue revisions in that same page; create multiple resource pages only for a user-requested website or separate documents.",
    ],
    commands: [
      "showai pages create --project PROJECT --title 'Research result' --json",
      "showai pages create --project PROJECT --input page.showai.json --json",
      "showai pages read PAGE --project PROJECT --json",
      "showai pages diff PAGE --project PROJECT --since PREVIOUS_REVISION --json",
      "showai pages apply PAGE --project PROJECT --input operations.json --base-hash CURRENT_HASH --base-revision CURRENT_REVISION --json",
      "showai pages save PAGE --project PROJECT --input page.showai.json --base-hash CURRENT_HASH --base-revision CURRENT_REVISION --json",
    ],
    input: {
      operations: [
        { type: "page.set", fields: { title: "Updated finding" } },
        {
          type: "block.text.set",
          blockId: "STABLE_BLOCK_ID",
          text: "Supported finding.",
        },
      ],
      otherOperations: [
        "component.insert: kind, data, parentId?, afterId? (adds a catalog component through the editor's insertion path; omitted afterId appends, null inserts first; a stepper's steps[].blocks [{kind,data}] places components inside each step in the same insertion; data may carry $binding to insert a block already bound to a dataset, see the shared-data operation format)",
        "block.insert: node, parentId?, afterId?",
        "block.remove: blockId",
        "block.replace: blockId, node",
        "block.move: blockId, parentId?, afterId?",
        "block.attrs.set: blockId, attrs (merges the listed attributes; null removes one; never include id)",
        "diagram.insert: nodes, edges?, parentId?, direction?, origin?, spacing? (labelled Board shapes and bound arrows in one step; see the whiteboard operation format)",
        "diagram.arrange: nodeIds, direction? (re-lays out existing connected Board objects along their arrows; see the whiteboard operation format)",
        "component.props.set: blockId, props (replaces only the listed top-level data keys of an existing component; custom components keep componentId, version and integrity; on a block bound to a dataset it writes the dataset, see the shared-data operation format)",
        "component.ref.set: blockId, version, integrity, componentId? (points a custom component block at another exact revision; keeps id, props and binding; props must satisfy the new schema)",
        "component.binding.set: blockId, binding (binds a component block to a project dataset; a props binding drops the block's values outside local; see the shared-data operation format)",
        "component.binding.remove: blockId, keep? ('snapshot' keeps the shown props in the block, 'local' keeps only its own values)",
        "comment: text, blockId?, quote? starts a thread on a block, on quoted text (exact text inside one paragraph, heading or code block; blockId narrows the search) or on the page; comment: threadId, text?, resolved? replies and/or resolves (true) or reopens (false). page_read lists open threads in comments.open with threadId, anchor, detached and each comment's author; your comments are signed as the Agent",
      ],
    },
  },
  datasets: {
    purpose:
      "Let blocks on several pages read and write one shared value (a dataset) instead of copying data between pages.",
    rules: [
      "A dataset is a project file (datasets/ID.json) with its own hash and revision; it holds one JSON value. A component block binds to it through data.$binding; the page stores only the binding and the block's own values, so dataset edits never change the page hash and page conflicts never involve the shared data.",
      "props binding {dataset, props:{path?, local?:[keys]}}: the dataset value (or the object at path) supplies the component's top-level props, except the local keys, which each block keeps for itself (e.g. title, view). A props-bound block stores only its local keys and $binding: storing any other key in its data (component.insert, block.attrs.set, page_save) is rejected with INVALID_DATA, and component.props.set writes keys outside local into the dataset, so every block bound to it shows the change. To make a key block-only, rebind with component.binding.set and a local list that includes it. Share an existing block with dataset_write(action:create) fromBlock {pageId, blockId, baseHash, baseRevision?, local?}: baseHash is required; baseRevision is optional and, when given, must be the page's current revision (otherwise CONFLICT and nothing is created). Omitted local keeps a database's title, view, groupBy, calendar and views with each block, and keeps nothing local for other kinds. A custom component's props schema then guards every write. The create receipt (with value or fromBlock) returns the dataset, its hash and revision, so no dataset_read is needed afterwards; fromBlock adds page {pageId, blockId, hash, revision} to use as the next page_apply baseHash/baseRevision.",
      "Show the same data in another block in one of two ways. New block: component.insert with data {LOCAL_KEYS…, $binding:{dataset, props:{local:[…]}}} inserts it already bound in that page_apply, e.g. a database {title, view:'calendar', calendar:{dateColumn:'due'}, $binding:{dataset:ID, props:{local:['title','view','groupBy','calendar','views']}}}; leave out the shared keys (columns, rows). Existing block: component.binding.set {blockId, binding}; component.insert returns no block id, so to bind a block inserted earlier take its id from the page_apply result document (response full, the default, or source; receipt has no document) or page_read. With a props binding, binding.set keeps the block's local keys and drops all its other values, so the block needs no columns or rows beforehand. Local settings are not checked against the block's own data, so a database calendar, groupBy or views may name columns that exist only in the dataset; they are kept, and the database checks them against the resolved columns when it renders. Neither path checks that the dataset exists: afterwards page_read bindings[].error names a missing dataset and issues lists unresolved paths.",
      "collections binding {dataset, collections:[{key, into, from, where?, fields?, derived?, defaults?, label?}]}: records along from (e.g. 'objectives[*].keyResults[*].tasks[*]') appear as items of the array prop into (e.g. a database's rows), after the block's own items. Item ids are KEY:RECORD_ID. fields map shown fields to the record's own fields and write back (string, or {from, map?:{shown:stored}, otherwise?, empty?:'remove'|'keep'}; use empty:'remove' for optional dates). derived fields are read-only: a reference ('../title' climbs one level), {value}, {template:'… {../title}'} or {lookup:'areas', by:'../area', field:'name'}. Other fields (and defaults) are stored with the block per item in $binding.overlay. Several collections can fill the same into. Manual items of the block stay untouched. A block with only collections keeps all its own values when bound, and they are checked as that component's data: a database needs its own columns for every shown field (ids matching the fields, derived and defaults keys), and calendar columns (dateColumn and the others) must be among them.",
      'Records keep stable ids. Writes address them by id path, e.g. objectives[id=o1].keyResults[id=k1].tasks[id=t1].due or ["objectives",{"id":"o1"},…]. Lists without ids are replaced as one value, so give list items ids when several writers edit them.',
      "Concurrency: every write carries the value it started from. Changes to different records or fields merge automatically; a field changed differently by two writers is a conflict: nothing is written, CONFLICT returns details.conflicts [{path, base, mine, theirs}], and the editor keeps the person's version visible until they choose. Never resolve by rewriting the whole value from an old read.",
      "Typed records: a dataset shaped like a database ({columns, rows}) is typed by its columns. dataset_read(action:read, query:{filter, sorts, search}) returns the records that pass a filter group ({join:'and'|'or', conditions:[{column, operator, value?} | one nested group]}) in sort order, with relation titles, rollups and formula values on each record; operators per column type are listed in catalog_describe(database, view:'guide').fieldTypes, which also lists field types library components contribute (contributes.databaseField). A relation column {type:'relation', relation:{dataset, reverse?:{name}}} links records of another such dataset by id; with reverse, databases bound to that dataset show the links back. Formula, rollup and reverse values are computed: never write them into rows, and leave $derived (the computed snapshot page_read shows) out of writes. Custom components bound to the same records filter them with queryRecords from showai:components.",
      "Check showai_capabilities.datasets.protocol is showai-datasets-v1 first. Read with page_read (bindings lists each bound block's dataset, hash, resolved props and in sources the record path of each mapped item; kept in response source, omitted in receipt) or dataset_read(action:read); both remember the read so later writes merge. page_apply component.props.set on a bound block takes props as shown (e.g. rows including mapped rows) and writes mapped fields to the dataset and other fields to the block in one save; removing a mapped row or changing a derived field is rejected. A read only counts for the connection that made it: every new MCP connection (each page_read/dataset_read in a fresh launch, another Agent, a script) is a separate reader. When the write happens in a different connection than the read, pass page_apply datasetBases with the hashes you read: page_read returns datasetBases {datasetId: hash} ready to pass (projectId/datasetId for another project's dataset), dataset_read returns hash. Without either, MISSING_BASELINE names the dataset and the datasetBases key to send. Every component.props.set on a bound block needs this baseline, even one that changes only local keys (title, view, calendar). dataset_write(action:create) does not count as a read: to change a block bound to the new dataset, pass its receipt hash in datasetBases. component.insert with $binding, component.binding.set and binding.remove need no baseline. dataset_write(action:apply) changes the value directly with set/remove/insert/move operations and the baseHash from your read.",
      "External files: dataset_write(action:link) keeps a dataset's value in a file outside the content library instead of the project. .json holds any JSON value; .csv/.tsv hold a table as {columns, rows}; .xlsx is read-only and reads every sheet as {sheets:[{name, rows:[[cell, …], …]}]} with cells as text, numbers, true/false, ISO date strings or null (the first row is whatever the sheet holds; bind with collections or a props path into it). Text files must be UTF-8 (Excel 'CSV UTF-8'; other encodings are refused) (first row names the columns; cells read back as text, numbers or true/false; give rows an id column so writes address them, e.g. rows[id=m1].date, and bind with collections from 'rows[*]'). Without datasetId it creates a dataset from an existing file (or writes value into a new file); with datasetId it moves the dataset's value into a new file (use 'dataset'), replaces it with an existing file (use 'file'; required when both hold data), or links this device's copy of an external dataset's file. Linking never overwrites an existing file. path null copies the current content back into the library and stops reading the file, which is kept; dataset_delete also keeps the file.",
      "Online data: dataset_write(action:link, url) reads a .json/.csv/.tsv/.xlsx document from an http(s) address (format infers from the address's extension; pass format otherwise). It is read-only, needs a successful first fetch, and stores the address (never credentials: an address with user:password is refused) with the project, so every device reads the same address. A read fetches again when the last fetch is older than refreshSeconds (default 300, 0 = only on refresh, max 86400), revalidating with ETag/Last-Modified; dataset_read(action:read, refresh:true) fetches now. Hosted connections can link online data but not files. With datasetId, linking an address replaces the dataset's own value only with use 'file'.",
      "Every read reports status, editable and warnings (dataset_read, dataset_read list, page_read bindings[]). status ok: current data. stale: the source cannot be read now (file missing or unparseable, address unreachable, schema no longer met), so the value is the last one read on this device; it is shown but cannot be written, and page_read datasetBases omits it. empty: nothing was ever read here (e.g. a file not linked on this device); dataset_read then fails with SOURCE_UNAVAILABLE and the binding has no props. editable is true for library data and .json/.csv/.tsv files, false for online data, .xlsx and stale values. For page_read bindings[] it says what edits of the block can change: {paths:[…]} when only part of it can, e.g. rows mapped from read-only data next to the block's own fields and items ('*', 'title', 'rows[*]' are writable; entries starting with ! such as '!rows[id=task:*].title' are read-only parts of them; mapped items have ids '<collection key>:<record id>'). warnings[] are {code, level, stage, datasetId, message, actions}: code SOURCE_NOT_LINKED, NOT_BUNDLED (another device's file, synchronized without its copy), SOURCE_MISSING, SOURCE_UNREACHABLE, PARSE_FAILED, SHAPE_CHANGED (the dataset schema rejects the new content), TRANSFORM_FAILED, OUTPUT_INVALID (see transforms), WRITE_CONFLICT (this device's file and its synchronized copy were both changed), TOO_LARGE or READ_ONLY; stage is location, format, transform, writeback or capacity; actions name what helps (link-file, retry, open-file, ask-agent, packaging). Writing read-only data fails with READ_ONLY before anything changes; writing a stale dataset fails with SOURCE_UNAVAILABLE. Tell the person what the warning says and offer its actions; never write a stale value back.",
      "Transforms: dataset_write(action:transform, name, inputs {name: datasetId or {project, dataset}}, script) creates a read-only dataset computed from up to 16 other datasets of any kind (library data, files, online data, other transforms). The script defines function transform(inputs, helpers) and returns the value synchronously; inputs are JSON copies by name, the output is JSON data (plain objects, arrays, strings, finite numbers, booleans, null) of at most 8 MiB. It runs in a sandbox with only the JavaScript built-ins and helpers, for at most 2 s and 64 MiB. helpers work on the .xlsx shape {sheets:[{name, rows}]} with 0-based row/column indices and A1 references: sheet(book, nameOrIndex), cell(sheet, 'B3'), range(sheet, 'A1:C10') (rows of values), find(sheet, valueOrPredicate) ({row, column, ref, value} or null), table(sheetOrRows, {header: rowIndex}) (objects keyed by the header row, up to the first blank row) and columnName(index). Test a script first with dryRun:true (output value or preview, ms, or code/message/line; nothing is saved). Change a transform with datasetId, baseHash (the hash dataset_read returned, also when stale) and script and/or inputs; definitions are versioned like other datasets, outputs are cached on the device only. A read returns the output, editable false, the definition in dataset.transform {inputs, script} and transform {scriptHash, inputs (status and hash of each), lastRunMs, ranAt}; the script runs again only when an input or the script changed. Online inputs are fetched again by their refreshSeconds when the transform is read; changes of library data and linked files refresh open windows showing a transform computed from them. A stale input gives a stale output with that input's warnings; an input without a value, a failing script (TRANSFORM_FAILED with the error and line), output that is not JSON (OUTPUT_INVALID) or larger than 8 MiB (TOO_LARGE) show the last good output as stale, or SOURCE_UNAVAILABLE with details.warnings before any run succeeded. TRANSFORM_FAILED and OUTPUT_INVALID name the transform's own datasetId; read its script and inputs, fix the script and check it with dryRun before saving. Inputs cannot form a cycle (INVALID_DATA). Blocks bind to a transform like any dataset; its values are read-only in them (the block's own props and items stay editable) and writes fail with READ_ONLY. dataset_write(action:link, path:null) copies the current output into an ordinary dataset; dataset_delete refuses inputs of transforms (details.transforms).",
      "A linked file is read on every read; .json/.csv/.tsv files are written back on every write (atomic replace, keeping the file's indentation, line endings and quoting); changes made to the file elsewhere appear in open windows and merge with writes made from an earlier read like any other writer. The library stores the dataset's name, schema, source format and file name; the absolute path is linked per device. Synchronization carries a copy of each linked file (source.bundle, at most 64 MiB) by default: a device without its own link reads the copy (list source.bundled true) and may edit it (JSON/CSV/TSV); the device that links the file writes the edit into its file, or keeps its file and reports WRITE_CONFLICT when the file changed there too (the next change of the file is shared). The person chooses what travels: project_sync_status returns packaging {items:[{id, kind, name, bytes, choices, choice, blocks, available}], bytes, limits}, and project_sync({packaging:{itemId:'bundle'|'skip'}}) stores their choice with the project. Without a copy, other devices get SOURCE_UNAVAILABLE (NOT_BUNDLED or SOURCE_NOT_LINKED, details.source with format, name and path if linked) and dataset_read(action:list) marks source.available false. Report that to the person and link the file only when they name it; never guess a path. Hosted (remote) connections cannot link files.",
      "Exports, page images and board_read render a snapshot of the current shared data. An export of pages using files of this device (datasets read from them, transforms computed from them, resource files) stops with CONFIRMATION_REQUIRED and details.packaging {items:[{id, kind (file-dataset, url-dataset, transform-output, file-resource, url-resource), name, bytes, choices, defaultChoice, choice (default or the person's last choice), blocks, available}], bytes, limits {itemBytes, totalBytes}, remainingBytes} and writes nothing: show the person each item with its size (the export no longer updates with the file and its readers see the data), then repeat page_export with packaging {itemId: choice}; items left out keep their choice, externalData 'embed' carries everything that fits. Choices: bundle (data snapshot) or skip (blocks show only the dataset and file name); keep-url keeps an address without its data; transform outputs result, inputs (input values as JSON files beside an html export or in a site's inputs/), both, skip; resource files embed or skip; web resources keep-url (default) or embed. Online data and library data need no confirmation. Exports carry no device paths. page_present shows the data in the conversation without asking; its result lists the same externalSnapshots and its delivery files carry the data, so ask the same way before handing those files to anyone. component.binding.remove keep 'snapshot' detaches a block with a copy of what it shows. dataset_delete refuses while blocks still bind to the dataset and lists them; deletion cannot be undone in the app, so confirm with the person first. A conflict shown in the workbench stays in that window's draft until the person chooses; Agents only see saved values. Moving a page to another project keeps its bindings pointing at the original project (binding.project).",
    ],
    commands: [
      "showai datasets list --project PROJECT --json",
      "showai datasets read DATASET --project PROJECT [--path 'objectives[id=o1]'] --json",
      "showai datasets create --project PROJECT --name 'OKR' --input from-block.json --json",
      "showai datasets apply DATASET --project PROJECT --input operations.json --base-hash HASH --json",
      "showai pages apply PAGE --project PROJECT --input bind.json --base-hash HASH --base-revision REVISION --json",
      "showai datasets link --project PROJECT --name 'Schedule' --file /abs/path/schedule.csv --json",
      "showai datasets link DATASET --project PROJECT --file /abs/path/new-data.json --use dataset --json",
      "showai datasets link --project PROJECT --name 'Rates' --url https://example.com/rates.csv --refresh-seconds 600 --json",
      "showai datasets read DATASET --project PROJECT --refresh --json",
      "showai datasets link DATASET --project PROJECT --embed --base-hash HASH --json",
      "showai datasets transform --project PROJECT --name 'Monthly' --inputs inputs.json --script transform.js --dry-run --json",
      "showai datasets transform --project PROJECT --name 'Monthly' --inputs inputs.json --script transform.js --json",
      "showai datasets transform DATASET --project PROJECT --script transform.js --base-hash HASH --json",
      "showai export --project PROJECT --page PAGE --format html --out ./page.html --packaging decisions.json --json",
      "showai datasets delete DATASET --project PROJECT --base-hash HASH --json",
    ],
    input: {
      fromBlock: {
        fromBlock: {
          pageId: "PAGE",
          blockId: "OKR_BLOCK",
          baseHash: "PAGE_HASH",
          local: ["title"],
        },
      },
      datasetOperations: [
        {
          op: "set",
          path: "objectives[id=o1].keyResults[id=k1].tasks[id=t1].due",
          value: "2026-10-24",
        },
        {
          op: "insert",
          path: "objectives[id=o1].keyResults[id=k1].tasks",
          value: { id: "t9", title: "New task" },
          after: "t1",
        },
        { op: "remove", path: "objectives[id=o2]" },
      ],
      insertBoundDatabase: [
        {
          type: "component.insert",
          kind: "database",
          data: {
            title: "Calendar",
            view: "calendar",
            calendar: { dateColumn: "due" },
            $binding: {
              dataset: "DATASET",
              props: {
                local: ["title", "view", "groupBy", "calendar", "views"],
              },
            },
          },
        },
      ],
      bindDatabase: [
        {
          type: "component.binding.set",
          blockId: "SCHEDULE_DATABASE",
          binding: {
            dataset: "DATASET",
            collections: [
              {
                key: "task",
                into: "rows",
                from: "objectives[*].keyResults[*].tasks[*]",
                where: { field: "due", exists: true },
                label: "全景 · 任务",
                fields: {
                  title: "title",
                  date: { from: "due", empty: "remove" },
                  done: "done",
                },
                derived: {
                  project: "../../title",
                  cat: { lookup: "areas", by: "../../area", field: "name" },
                  source: { template: "全景 · {../title}" },
                },
                defaults: { kind: "截止" },
              },
              {
                key: "kr",
                into: "rows",
                from: "objectives[*].keyResults[*]",
                where: { field: "due", exists: true },
                fields: {
                  title: "title",
                  date: { from: "due", empty: "remove" },
                  done: {
                    from: "status",
                    map: { true: "done", false: "todo" },
                    otherwise: false,
                  },
                },
                derived: {
                  project: "../title",
                  cat: { lookup: "areas", by: "../area", field: "name" },
                },
              },
            ],
          },
        },
      ],
    },
  },
  containers: {
    purpose:
      "Create native Page and Board containers that can nest, expand and share one editable source.",
    rules: [
      "Page and Board are discoverable native components in the same component catalog as Markdown, images and charts. Read their guides, schemas and examples; use component.insert with kind page or board. Native containers retain a surface node in the shared content tree and do not use a widget data wrapper.",
      "New resources use artifact version 3. The root and nested containers are {type:'surface',attrs:{id,kind:'page'|'board',name},content:[...]}. New resources default to Page; --kind board creates an empty Board.",
      'region is a catalog layout component: component.insert kind:"region", data:{mode:"grid",columns:2,gap:24,minColumnWidth:320,blocks:[{kind,data}]}. It saves a native region, shows only its children, and creates no viewport. columns is a maximum; CSS uses the available container width and minColumnWidth to reduce columns. Existing regions default to 320 px per column. component.props.set updates name/mode/columns/gap/minColumnWidth; modify children with component.insert or block operations. Nest a flow region to keep several blocks in one grid cell.',
      "Page lays out its children in tree order and uses normal vertical reading. Board places its children in a local coordinate space and owns its own pan/zoom. Regions are flow/grid/free layout groups; they do not create another viewport.",
      "Ordinary catalog components inserted directly into a Board or free-layout region are wrapped in an editable Page. For related components, first create one Page with a known nodeId and insert its children using that Page's parentId; retain drawings and shapes as canvas objects.",
      "Page native outlines are optional attrs.outline on surface(kind=page), updated with block.attrs.set on the Page ID. Configuration: {version:1,enabled:true,source:{mode:'headings',maxLevel:3,overrides?:{[headingId]:{title?,hidden?}}}|{mode:'manual',entries:[{id,title?,nodeId?,children?}]},initialState:'auto'|'expanded'|'collapsed',placement:'auto'|'floating'|'docked',width:220,renderer?:{componentId,version,integrity,props}}. Use exact renderer revisions. Omit renderer for the built-in reading index. Disable with enabled:false; null removes the outline. Scope excludes nested container contents. Reading controls and branch state never write content. Standard/wide/full layouts use actual Page space; full-width outlines float, and narrow Pages use drawers.",
      "A custom outline is a versioned component with manifest.role:'page-outline', pageOutlineProtocol:1 and category:'outline'. Its React entry receives {props,outline,navigate,setBranchExpanded,collapse}; outline is {protocol:1,pageId,items:[{id,title,level,navigable,children}],activeItemId,expandedItemIds,container:{placement,width,height},theme,locale}. navigate(itemId), setBranchExpanded(itemId,boolean) and collapse() are validated host actions, available in read-only readers. Never navigate by DOM access or save state through onChange. The same compiler/schema/versions/sandbox/portable dependency flow applies; attach it to attrs.outline.renderer rather than component.insert. See examples/page-outline-index and examples/page-outline-path and docs/page-surface.md for the protocol.",
      "A Page may set attrs.frameless:true to hide its frame, background and title line while retaining editable content. Set it with block.attrs.set {blockId, attrs:{frameless:true}}; attrs merge into the existing ones and must not include id. The boolean attribute is not valid on Boards or ordinary components.",
      "The parent owns each child's outer frame in document.layout[nodeId]: {x,y,width,height?,heightMode?}. Surface heightMode is fixed or auto; auto is only for Pages. Board frames remain bounded even when internal content extends far away. Root nodes have no parent frame.",
      "document.surfaceViews[surfaceId] stores {initial,saved:[{id,name,targets}],readingOrder}. Every target must belong to that surface. Page order follows the content tree. Current cameras, scroll, selection and expansion are personal state and never enter content hashes.",
      "Use component.insert with kind, data and optional parentId for catalog components. surface.create with kind, optional name/nodeId/parentId remains available for explicit container construction; surface.wrap wraps nodeId (or the root) in a new Page or Board while retaining all original identities. Use block.insert/move/remove/text.set for content and surface.layout.set for frames. surface.view.save/remove and surface.reading-order.set accept optional surfaceId.",
      "Drawings live inside Boards: {type:'drawing',attrs:{id,name,tool:'pen'|'highlighter'|'rectangle'|'ellipse'|'arrow',color:'#252629',fillColor:'none',strokeWidth:2.5,extent:[width,height],points:[{x,y},...]}}. Color and optional fillColor use six-digit hex values; fillColor may also be none and fills rectangles/ellipses. Stroke width is 0.5–40 in local drawing units. Highlighter renders its freehand stroke at 35% opacity; use a wider stroke, e.g. 16. Points are local to their frame; frame position is in layout. Keep shapes inside a Board when inserting them into a Page.",
      "Rectangles, ellipses and arrows may carry attrs.label: plain text up to 2000 characters, newlines allowed, centred and wrapped inside the shape or shown at the arrow's midpoint, drawn in the shape's color. attrs.labelSize sets its font size in Board units (8–160, default 16; the editor offers 14, 16, 22, 30). Put text that belongs to a shape in its label instead of a separate Page. Change it later with block.attrs.set {blockId, attrs:{label, labelSize}}; null removes either attribute. An explicit frame does not grow with its text: check the result with board_read and enlarge the frame with surface.layout.set when needed.",
      "When block.insert adds a drawing, omitted fields are derived: color #252629 and stroke width 2 (pen 2.5, highlighter 16); rectangle and ellipse points and extent from the frame set with surface.layout.set in the same batch; without a frame, the shape gets one sized to fit its label. Freehand strokes and unbound arrows still need points; their extent and frame follow from the points.",
      "Board frames may include rotation in degrees (-360 to 360) for drawings other than arrows and for images. Page, Board and interactive widgets stay upright. Nonzero rotation requires an explicitly positioned child of a Board or free-layout region. Optional contentSize:{width,height} is a measured content-size hint, not a CSS height; preserve it when reading, never invent it. It is used only at the matching frame width and refreshed by real layout during authoring. Reading alone does not save measurements. Optional locked:true protects a frame from pointer moves and resizes in the editor; omit the field to unlock. Preserve it unless the request is to unlock.",
      "An arrow may add attrs.bindings:{start?:{targetId,anchor?:{x,y}},end?:{targetId,anchor?:{x,y}}}. Anchors range from 0 to 1 in the target's unrotated frame; an omitted anchor becomes the edge midpoint facing the other end. An arrow bound at both ends needs no points, extent or frame: Core computes them. Targets must be framed siblings of the arrow under a Board or free-layout region, and cannot be arrows. Flow/grid layout cannot supply endpoint coordinates. Core resolves stored points after target layout changes. Removing or reparenting a target detaches the affected endpoint at its last stored position; moving an entire native surface preserves its internal relationships. Changing a free region to flow/grid detaches bindings on its direct arrow children and clears direct child rotations. Nested Boards/free regions retain their own internal geometry. Arrows remain drawing nodes arranged by the new layout; undo restores the prior geometry.",
      "surface.layout.set on an arrow alone detaches its bindings. Put the arrow and its transformed targets in the same operations batch to retain their internal bindings. A no-op frame update does not detach. Explicit full-document writes keep supplied bindings authoritative; clear a binding to make that endpoint free. Template copies remap internal binding IDs, and partial exports detach references to omitted targets. Validate the actual rendered result after content-size changes.",
      "Inline containers are owned subtrees in one resource. Expanding edits the same node; it does not create a new page or reference another file. resource.parentId is a project folder id; operation.parentId is a content-container id.",
      "Legacy v1 documents adapt to Page, v2 whiteboards retain Board placement. surface.upgrade migrates explicitly with a base hash. First managed saves preserve exact originals and existing snapshots. Never downgrade a stored resource's model version.",
      "Template application preserves container kinds. Insertion into an existing resource adds the template root as a module and remaps all node, layout and view references. Exports and --blocks selections retain necessary container ancestors.",
    ],
    commands: [
      "showai pages create --project PROJECT --kind page --title 'Report' --json",
      "showai pages create --project PROJECT --kind board --title 'Workspace' --json",
      "showai pages apply PAGE --project PROJECT --input operations.json --base-hash HASH --base-revision REVISION --json",
      "showai template apply TEMPLATE --project PROJECT --page PAGE --parent SURFACE_ID --base-hash HASH --base-revision REVISION --json",
    ],
    input: {
      operations: [
        { type: "surface.upgrade" },
        {
          type: "surface.create",
          kind: "board",
          nodeId: "analysis",
          name: "Analysis",
        },
        {
          type: "surface.create",
          kind: "page",
          parentId: "analysis",
          nodeId: "evidence",
          name: "Evidence",
        },
        {
          type: "surface.layout.set",
          nodeId: "analysis",
          layout: { x: 0, y: 0, width: 800, height: 460, heightMode: "fixed" },
        },
        {
          type: "surface.view.save",
          surfaceId: "analysis",
          view: { id: "reading", name: "Evidence", targets: ["evidence"] },
          initial: true,
        },
      ],
    },
    next: "showai guide document --json",
  },
  whiteboard: {
    purpose:
      "Board layout and drawing use the shared recursive container model.",
    rules: [
      "New content defaults to Page. Board is an explicit container kind and can be embedded at any container level. Read guide containers for the complete v3 schema, ownership and operations.",
      "Draw a boxes-and-arrows diagram that people will keep editing on the Board with one diagram.insert operation: {type:'diagram.insert',parentId?,direction?:'right'|'down'|'left'|'up',origin?:{x,y},spacing?:{node?,rank?},nodes:[{id,label?,shape?:'rectangle'|'ellipse',labelSize?,x?,y?,width?,height?,color?,fillColor?,strokeWidth?,name?}],edges:[{id?,from,to,label?,labelSize?,color?,strokeWidth?,name?}]}. It creates native labelled shapes and arrows bound at both ends. parentId names a Board or free-layout region and defaults to the root Board.",
      "Give every node x and y (relative to origin) or none of them. Without positions the nodes are laid out along the edges in the given direction (default right), starting at origin or beside the existing content. Sizes fit each label unless width and height are given. Edge ids default to FROM-to-TO; edges may form cycles. Edges may also point at framed objects already in the same container; only new nodes are laid out. Node ids must be new and become the stored node ids.",
      "Node ids become the stored node ids. Shapes and arrows created this way are ordinary drawings: change them later with block.attrs.set (label, labelSize, colors), surface.layout.set (frames) or block.remove, by stable id. After writing, read the Board with board_read and fix overlaps or text that does not fit; element index items include each drawing's label.",
      "To tidy existing connected objects, send {type:'diagram.arrange',nodeIds:[...],direction?:'right'|'down'|'left'|'up'}. It lays out the listed unlocked, framed objects of one container along the arrows between them (at least one such arrow; listed objects without arrows join the layout), keeps the group's top-left corner, and re-attaches those arrows to facing sides. List shapes and other objects, not arrows. Arrows to unlisted objects stay bound and follow; unlisted objects and unbound arrows stay where they are, so leave out anything that must not move, and check with board_read that the arranged group does not cover it. It uses the same layout as the editor's arrange-along-arrows command.",
      "Use native shapes for sketches, annotations and drafts the reader will rearrange by hand. For a structured diagram the reader explores (steps, branches, sequences, layers), a catalog component such as flowchart, sequence-diagram or layer-diagram is usually clearer; a mechanism with objects that hold state and change step by step fits mechanism-diagram, and a hand-drawn figure the reader only views fits svg.",
    ],
    commands: [
      "showai guide containers --json",
      "showai pages create --project PROJECT --kind board --json",
    ],
    input: {
      operations: [
        {
          type: "diagram.insert",
          direction: "right",
          nodes: [
            { id: "client", label: "Client" },
            { id: "api", label: "API service", fillColor: "#ede9fe" },
            { id: "cache", label: "Cache" },
            { id: "db", label: "Database", shape: "ellipse" },
          ],
          edges: [
            { from: "client", to: "api", label: "request" },
            { from: "api", to: "cache", label: "1 read cache" },
            { from: "api", to: "db", label: "2 on miss" },
          ],
        },
      ],
    },
    next: "showai guide containers --json",
  },
  document: {
    purpose:
      "Read the page JSON format only when authoring document blocks directly.",
    rules: [
      "This guide describes rich-text payloads inside regions and legacy v1 sources. New Page and Board resources use version 3; see guide containers. Explicit legacy documents remain compatible inputs.",
      "A document requires id, title and a doc content node. The store assigns the page identity and stable attrs.id values; retain existing block ids when revising.",
      "Text nodes use {type:'text',text,marks?}; empty paragraphs have content:[] rather than an empty text node.",
      "Headings use attrs.level 1–6. Lists contain listItem children starting with a paragraph. taskList contains taskItem with attrs.checked. Tables contain tableRow then tableCell/tableHeader, each containing paragraphs/blocks.",
      "Links use a link mark with attrs.href: http(s), mailto or tel; #BLOCK_ID for a block on the same page; or showai://project/PROJECT/page/PAGE, optionally ?blocks=ID,ID, for another saved page and the blocks, components or Board objects to show there (at most 100 IDs, no #fragment). Readers follow page links in the workbench, in site exports between exported pages, and through the ShowAI app elsewhere. To link words in an existing paragraph or heading, block.replace it with a node that keeps the same attrs.id; removing and reinserting gives it a new ID and breaks links to the old one. Code uses codeBlock with text children and optional attrs.language. Callout/toggle contain blocks; toggle attrs.title/open configure its heading. A stepper shows ordered steps one at a time: its children are step nodes (1–12), each with attrs.title and any blocks, including widgets. Create it with component.insert kind stepper, then put content into a step with component.insert or block.insert using parentId = that step's id; which step a reader has open is never saved to the Page; the App remembers it for that reader on that device.",
      "Images use attrs.src and alt: an http(s) address, an embedded raster data URI, or a file: reference to a local image (guide component, local files). A widget uses attrs.kind plus attrs.data. Query that component's guide/schema/examples before supplying data.",
    ],
    commands: [
      "showai catalog describe chart --view guide --json",
      "showai pages create --project PROJECT --input page.showai.json --json",
    ],
    input: {
      format: "showai",
      version: 1,
      document: {
        id: "authored-source",
        title: "A supported finding",
        content: {
          type: "doc",
          content: [
            {
              type: "heading",
              attrs: { level: 2 },
              content: [{ type: "text", text: "Finding" }],
            },
            {
              type: "paragraph",
              content: [{ type: "text", text: "Describe the evidence." }],
            },
          ],
        },
      },
    },
    next: "showai guide authoring --json",
  },
  catalog: {
    purpose:
      "Discover suitable components or templates with small summaries; request only the detail needed for the next operation.",
    rules: [
      "catalog list and public catalog list return every matching name, description and scenario by default, with IDs, scopes and available revision identities for detail lookup. A query matches any of its space-separated terms and lists entries matching more terms first. Omit query, limit and cursor to discover the full accessible catalog. Explicit limit (1–50) opts into pagination with nextCursor; retain the same limit/query/scope for subsequent pages. Restart without a cursor if the catalog changed.",
      "Only for explicitly requested catalog components use public_catalog_list with kind=component and view=compact (CLI: public list --kind component --view compact). Omit limit and cursor for all rows. Read each row using columns: id, name and one scenario, with kind first for a mixed catalog. Read the chosen ID's guide for props and conversation limitations.",
      "Scopes are builtin, global, published and project. Shared scopes are immutable; author changes in an explicitly selected project.",
      "Component discovery without scope returns all built-ins plus the selected project's components (one recommended revision per id/scope; versions=all lists available package versions); without a selected project it returns built-ins only. Explicit scope global, published or all includes shared resources. Template discovery keeps its existing all-scope default. Keep each returned scope/version/integrity when reading details, including components that share an ID.",
      "List entries contain names, descriptions, scenarios and lookup identities. Each component entry also carries signature: one line derived from its props schema with the data fields and their types, required fields first, nested structures collapsed to {…} and trailing fields to … when the line would exceed 320 characters. Use it to judge fit and prepare data; field meanings, omission behavior and relation rules stay in the guide and parameters views. Effects and repeated per-item commands are excluded. describe defaults to summary, where component effects and the quick jump commands a component declares are also available; a list query also matches command titles and keywords. Neither list nor summary includes the full schema, default data, page body or code.",
      "Views: guide for the versioned use contract, schema and compact example; development for implementation guidance without code; schema for props, examples for complete presets, dependencies for exact references, source for original code/template definition, full for all descriptive metadata. full still excludes source and executable runtimes.",
      "Use the rich-text component (kind text) for authored text. For new text prefer the shallow data {format:'markdown',content:'## Heading\n\n**Bold** text'}; it is converted into the same richtext tree. Use {format:'richtext',content:{type:'doc',content:[...]}} only for formatting Markdown cannot express, such as text color, highlight modes or alignment. Text marks include bold, italic, underline, strike, code, highlight (attrs.color; attrs.mode: lower by default, or full), link (Markdown [text](href) accepts the same targets, including showai:// page links and #BLOCK_ID) and textStyle (attrs.color/fontFamily/fontSize). Bold, text color and highlight are independent. Paragraph attrs.textAlign supports left/center/right/justify. component.insert creates a native richText node using the same component editor, with stable child IDs for page edits. Legacy widget/text and Markdown/plain strings remain readable and edit into richtext trees. Selection, hover and formatting controls belong to the component. Formulas use mathInline/mathBlock with attrs.latex; code stays literal. A page mention is a link to the page: [Page title](showai://project/PROJECT/page/PAGE). A component inside a line (a date or another component with a mention contract) is @[kind]{data} in Markdown, e.g. @[date]{\"date\":\"2026-11-20\"}, or the inline node {type:'inlineWidget',attrs:{kind,data}} in a richtext tree.",
      "Hover notes explain terms, abbreviations, symbols and formula variables without interrupting the text. In Markdown write [visible text]{note}; the text shows a dotted underline and readers see the note on hover, keyboard focus or tap. Inside any formula write \\note{part}{note}, e.g. $\\note{x_t}{noisy latent at step t} = \\sqrt{\\bar\\alpha_t}\\,x_0$; [$formula$]{note} annotates a whole formula. Notes may contain $...$ math, need balanced braces and hold 1-1000 characters. In richtext trees a text note is the mark {type:'annotation',attrs:{note}}; formula notes stay in latex. The same [text]{note} syntax works in documentation built-ins' inline markup, component titles and descriptions, and chart labels and series names. Custom components import NoteText (text with notes), NoteSvgText (inside SVG) or noteProps(note) (any element) from showai:components.",
      "Builtins expose an editable starting source. Read --view source, choose a new manifest id/version, then save it in the selected project.",
      'Video, Audio, PDF and References are built-in components. Query their schemas/examples. File components accept src as an http/https URL, a matching base64 data URI, or a file: reference to a local file of that type; local upload and embedded resources allow 64 MiB per decoded file, with 128 MiB per page (unique data URLs); page structure has a separate 16 MiB UTF-8 JSON budget. Component instance structure allows 8 MiB. Artifact JSON and final HTML each allow 256 MiB; the compressed conversation preview allows 1,000,000 bytes independently. runtime capacities exposes the current byte budgets. Online playback/loading needs network access (PDF URLs also need CORS). Local files: image, gallery, bookmark image, video poster, rich-text and Markdown image, and video/audio/pdf src fields take file:///absolute/path or file:~/path (each path segment encodeURIComponent-encoded; raster images png/jpg/gif/webp/avif, video mp4/m4v/mov/webm/ogv, audio mp3/m4a/aac/wav/ogg/oga/flac, pdf). The file stays where it is and adds nothing to the page budget; the ShowAI workbench shows it on the device that has it, and on a device without it the field shows a warning with link-file to choose a replacement. page_read lists every file: reference and web address in resources [{id, source file|url, kind, name, path, bytes, available, uses:[{blockId, field}]}]. Exports, page_present and rendered reads embed each local file that fits the resource budget and keep only the file name of the others; web addresses stay as addresses (readers load them online), and the export result lists localResources and onlineResources. Custom component sandboxes load https images, video and audio directly; a local file reference in their props shows through useResource(ref, kind) from showai:components, which also returns embedded data URIs as the address. Exports, page_present and rendered reads treat file: references in component props like resource fields: image, video, audio and PDF files are packaging items (uses name the block and the prop path, e.g. props.items[0].src), embedded as data URIs or kept as name-only file:<name>, and every other file: string keeps its name only, so copies carry no path of this device. To offer a large local original without embedding it, link to it with <a href="file:///absolute/path"> or file:~/path: a reader\'s click opens the file in the ShowAI workbench player (video, audio, image) or offers to show other files in their folder; the component never receives the bytes, and link clicks must bubble (do not stop their propagation). References stores id/title/authors/year/venue/doi/url/note; Markdown links such as [1](#ref-paper-id) target a stable item id.',
      "Compose in code with named imports from showai:components (RichText, Image, Table, Toggle, Stepper, Chart, Database, Metrics, Playground, Gallery, Bookmark, Video, Audio, PDF, References). Render text fields that may carry hover notes with NoteText (or NoteSvgText inside SVG); give any other anchor noteProps(note). Import custom children from showai:component/ID after declaring their exact refs in manifest.dependencies. Pass data, readOnly and onChange to each child. Compiled parents contain their children; promotion/publication copies the source dependency closure.",
      "Component source shows the entry file and a file index. Add --file PATH for a particular file or --file '*' for the complete original package.",
      "catalog remove ID --kind component|template [--version V] [--scope project|global|published] (MCP catalog_version action remove) deletes one revision, or every revision in that scope without --version. It refuses with IN_USE while pages (deleted pages too), packages or verified publications use it, listing them in details.uses; switch those blocks with component.ref.set or remove them first. Built-ins cannot be removed; global and published removals need a connection that is not bound to a project.",
    ],
    commands: [
      "showai catalog list --kind component --project PROJECT --json",
      "showai catalog list --kind template --scope global --query report --json",
      "showai catalog describe ID --kind component --project PROJECT --view guide --json",
      "showai catalog describe ID --kind component --project PROJECT --view schema --json",
      "showai catalog describe ID --kind component --project PROJECT --view examples --json",
      "showai catalog describe ID --kind component --project PROJECT --view source --json",
      "showai catalog import --project PROJECT --input ./component-package --json",
      "showai catalog save --project PROJECT --input component-source.json --json",
      "showai catalog remove ID --kind component --project PROJECT --version 1.0.0 --json",
    ],
  },
  component: {
    purpose:
      "Create a reusable React component only after reuse and composition leave a real expression or interaction gap.",
    rules: [
      "When a component guide returns authoringReference, follow its scoped source-file reference to the versioned production index. Read the original process and selected type/style guides plus inputs before generating new content. These authoring files are part of normal component use; implementation source remains a separate development step.",
      "documentation.version=2 can declare authoring:{entry:'authoring/index.json'}. Store the JSON index and guide records in source.files using the authoring schemas below. Guide SHA-256 is over the exact UTF-8 markdown. All referenced files and guide hashes are checked on save. Repository/commit/sourcePath/url and renderer kit/runner are optional for local authoring instructions; preserve full provenance and unmodified production files when wrapping an upstream project.",
      "Query catalog_describe view=parameters for generated schema + field meanings + real sample values. Select parameterPath for a field/subtree, follow parameterOffset/parameterLimit and reuse knownHash only for held text. Samples and schema defaults are not automatic data filling.",
      "Version 2 documents every schema parameter's meaning, optional omission behavior, units/coordinates where relevant and explicit opaque payloads. Declare unique/reference/index/sumMaximum relations in usage.rules; the same portable checker validates real inputs and offline sandboxes. Fallbacks declare a JSON value, from:{path,selection:first|last}, or computedFrom paths with an authored derivation description; instructions alone do not prove implementation behavior.",
      "New authored components provide manifest.documentation version=2; version=1 remains a legacy compatibility format. The versioned contract has reuse (general/domain/content-specific and boundaries; content-specific requires owner), usage (purpose, structure, input meanings, recipes, interactions/persistence, constraints and editing boundaries), and development (entry points, architecture, extensions, invariants and verification). The input.documentationSchema below is authoritative. Legacy imports without it remain readable and explicitly missing/unclassified.",
      "For derived values, declare manifest.reader=readData and export synchronous readData(props) JSON (up to 64 KiB) from the entry. Join computed fields back to source by stable IDs and mark derived fields. It executes in the component browser sandbox; do not read files or call services. Import a new version after adding or changing the contract.",
      "Query catalog_describe view contract for a component's versioned runtime contract and available object identities; instance:{pageId,blockId} resolves the selected page's actual objects, including shared data. New components declare manifest.contract version 1. It defines entities, typed events/actions, content slots, references, reading state and required host capabilities. The componentRuntime section of showai_capabilities reports host protocol support. Undeclared older packages remain legacy through compatibility adapters; never infer an event capability from a clickable UI.",
      "The component entry receives runtime; useComponentRuntime/useComponentAction/ComponentContent are available from showai:components. runtime.events.emit(name,target,payload) returns an acknowledged receipt with status handled, unhandled, unavailable or failed in every host. Notification events report facts; request events may run container actions. Keep default behavior for an unhandled request. Declare event payload and action input/output JSON Schemas; registered actions with effect content are blocked while read-only. runtime.update persists validated content; runtime.view.set persists declared reader state; runtime.slot describes page-outline or database-field context. Existing data/onChange/readOnly, goTo, viewState/onViewState, field/outline callbacks and activationTargets/onActivate remain legacy adapters. Legacy onActivate only confirms dispatch eligibility and is not an execution receipt.",
      "Describe input data, reader actions and resulting state before choosing an implementation. Search component summaries first; read source only for the chosen component being changed.",
      "Use the existing usage/development documentation fields to explain reader tasks, visual semantics, empty/error states, keyboard and narrow-view behavior, static alternatives and verification. Do not invent unsupported schema properties or cross-component interaction APIs.",
      "A local package contains manifest.json, props.schema.json and its React entry. The entry receives {data, onChange, readOnly, dataState, goTo}; onChange persists valid edits, while reading interactions keep source content unchanged.",
      "dataState is {status, editable, canEdit(prop, itemId?, field?)}. status is ok, or stale when shared data shows the value last read on this device because its source cannot be read now (render it as usual). editable is true, false or {paths} when only part of the block can change, e.g. table rows mapped from a read-only .xlsx next to the block's own title, columns and rows. Call canEdit before offering an edit control and show the rest read-only, e.g. dataState.canEdit('rows', row.id, 'title'). paths: '*' every top-level prop that is not an item list, 'title' one prop, 'rows[*]' the items of rows; entries starting with ! are read-only parts inside them: '!rows[id=task:*].title' for items whose id starts with task:, '!rows[id=t1].title' for one item. The host rejects changes outside these paths and shows why on the block; the component then receives its previous data.",
      "MCP component_save takes the package either inline as source {manifest,schema,source,files?,assets?} or, on a local connection, as directory: the absolute path of the package folder (manifest.json, props.schema.json, the entry and its files/assets), read without copying the code into the call. Both follow the same contract and budgets, including manifest.documentation for new components; legacy:true imports an existing package that predates documentation. Prefer directory for large sources or embedded assets.",
      "Hosts with a conversation also pass onContext and context. Call onContext({model, private?, label?}) from a reader action such as a 'hand to chat' button to give the conversation the current exploration state: model (JSON, up to 8 KiB) is visible to the Agent with the next message, private returns only to this component instance as context.private while the hand-over is pending (snapshot up to 16 KiB), label (up to 80 characters) names the chip. It returns true when handed over and false without a recent user gesture, throws on invalid snapshots, never saves the Page, never sends a message and never starts an Agent turn. Exports, previews and hosts without a conversation omit onContext: render the hand-over control only when it exists. Document the action in usage.interactions with persistence none; exploration state is not a schema field.",
      "Page blocks in the ShowAI App also pass viewState and onViewState. Call onViewState(value) when the reading state changes (selected tab, slider position, opened branch); value is JSON up to 16 KiB and undefined returns to the default. The App keeps it for this reader on this device and passes it back as viewState when the block mounts again, including after a restart and after a component version change; it never enters the Page, is not synced and is not visible to Agents. Check the selection against the current data on every render, since data may change before or while the page is open. Exports, previews, thumbnails, conversation previews and inline renders omit both props. Reading state is not a schema field; document those interactions in usage.interactions with persistence view.",
      "Every component also receives goTo(target) to move the reader: target is a page link showai://project/PROJECT/page/PAGE[?blocks=ID], '#BLOCK_ID' for the same page, or {pageId?, blockId?, projectId?} where omitted IDs mean the page holding the component. Call it from a click or key handler; it returns false without a recent user gesture and throws on a malformed target. A plain <a href> with a page link works the same way. The workbench opens the page and shows the block; a site export opens its own page file; other readers hand the link to the ShowAI app. Store target page and block IDs in the component's data (from pages_list and page_read), and document the action in usage.interactions with persistence none.",
      "Read references between pages with usePageReferences({direction:'to'|'from', pageId?, projectId?}) from showai:components; it returns {status: loading|ready|unavailable, items, pages, page} (pages: distinct pages in the whole index, while items stops at 200 references) and follows library changes in the App. Omitted pageId means the page holding the component. Declare manifest.pageReferences:true (a capability of the component's rendering, not a slot) so exported pages carry the page's references for the component; without it exports report unavailable. Declare a field holding a page link with usage.rules {kind:'page', path:'items[].page'}: values must be showai:// page links or empty, and they enter the reference index as kind component.",
      "Interactive components can import GestureBoundary from showai:components and set axes to x, y and/or zoom to own those gestures. Do not intercept unneeded axes. Native scroll regions and iframe contents already own their inputs.",
      "manifest.contributes declares the workbench slots the component fills; built-ins declare theirs the same way and catalog_list kind:'contribution' lists every filled slot. commands (at most 20): quick jump (Cmd/Ctrl+K) entries [{id (lowercase, unique), title, keywords?, run}], run {insert:{example?:INDEX}|{props?:{...}}} inserts this component into the open page (props must pass the schema; neither means defaultData) or {goTo:'showai://project/PROJECT/page/PAGE[?blocks=ID]'} opens a page. mention {prop, input:'date'|'text'|'options', options?:[{label, value, keywords?:[text]}]}: the @ menu of rich text fills that string prop and places the component inside the line; it then receives inline:true and renders as inline content (the built-in date component is the reference). databaseField {protocol:1, valueKind, operators?}: a database field type, with its named field export and cell editor described in the create-component database-field reference. mention and databaseField components are left out of the insert menus. Contributions belong to the immutable version; input.contributesSchema is authoritative and catalog_describe returns them.",
      "manifest needs id, name, version, description, scenarios, entry, defaultData, examples and documentation for new authoring. Default data and every example must pass schema; recipe exampleIndex must reference a real example. Documentation is part of immutable source and integrity. Read guide for use and development before changing implementation; source is separate.",
      "Use React, package-local imports or showai:components, including Flowchart. Custom children use showai:component/ID with exact manifest.dependencies refs. External npm libraries belong in the installed ShowAI runtime, not the skill package.",
      "Import into the selected project, use it in a real page and check the main interaction in desktop and exported HTML. New versions are immutable; shared promotion is explicit.",
    ],
    commands: [
      "showai catalog list --kind component --project PROJECT --json",
      "showai catalog describe ID --kind component --project PROJECT --view source --file index.tsx --json",
      "showai catalog import --project PROJECT --input ./component-package --json",
      "showai catalog save --project PROJECT --input component-source.json --json",
      "showai export --project PROJECT --page PAGE --format html --out ./component-preview.html --json",
    ],
    input: {
      documentationSchema: z.toJSONSchema(componentDocumentationSchema),
      runtimeContractSchema: COMPONENT_CONTRACT_SCHEMA,
      contributesSchema: z.toJSONSchema(contributionsSchema),
      authoringIndexSchema: z.toJSONSchema(componentAuthoringIndexSchema),
      authoringGuideSchema: z.toJSONSchema(componentAuthoringGuideSchema),
      parameterContract: COMPONENT_PARAMETER_CAPABILITIES,
    },
  },
  "template-extraction": {
    purpose:
      "Abstract a user-selected mature page into a reusable template while preserving the original example.",
    rules: [
      "Trigger when the user asks to save or extract a template. Finishing a page does not automatically create a template.",
      "Read the current page and compare prior hash before extraction. Separate stable narrative/layout from instance facts, data and optional sections.",
      "Replace instance content with filling guidance or honest empty states; describe input requirements in contentGuide, contexts in scenarios, component roles in related and realistic use in examples.",
      "New templates store a README, the guides that hold this kind of content's methods (what to collect, how to choose the trunk, which text styles and components fit, examples) and optional components; they do not repeat the presentation workflow. Applying starts an empty Page. Staged bundles (schemaVersion 1–3) and document/composition remain readable for historical references.",
      "Save in the project, apply to a new page and verify with different source material. Preserve the source page. Promote or publish only when requested.",
    ],
    commands: [
      "showai pages read PAGE --project PROJECT --json",
      "showai pages diff PAGE --project PROJECT --since PREVIOUS_REVISION --json",
      "showai catalog list --kind template --project PROJECT --query PURPOSE --limit 8 --json",
      "showai template save --project PROJECT --input template-definition.json --json",
      "showai template apply ID --project PROJECT --scope project --version VERSION --title 'Different content' --json",
    ],
    input: {
      id: "reusable-report",
      version: "1.0.0",
      name: "Report",
      description: "Reusable content structure",
      scenarios: ["REPORT_CONTEXT"],
      contentGuide: [
        {
          title: "Evidence",
          instructions: ["Fill with source-backed observations"],
        },
      ],
      related: [],
      examples: [],
      document: "ABSTRACTED_DOCUMENT_FROM_SELECTED_PAGE",
    },
  },
  templates: {
    purpose:
      "Use or compose reusable content structures while keeping template revisions immutable.",
    rules: [
      "New templates use a folder bundle: strict JSON-frontmatter README (schemaVersion 4), an ordered list of guide Markdown files and optional components. import/export manage directories; MCP template_save accepts the same portable files/assets object.",
      "The presentation workflow is mandatory and selected task templates are explicit pinned references. template_context returns each selected template whole: README, every guide and its component references. Staged bundles (schemaVersion 1–3) return their stage guides in stage order.",
      "Use a template's scenarios to choose it, guide to learn its content structure and related resources, and examples to see realistic sequences.",
      "Match reader task, required evidence, environment and content density before visual style. The runtime ships the mandatory system-presentation baseline and the paper-explainer method template; query the connected catalog for project and global templates and their exact revisions.",
      "contentGuide describes required inputs, optional sections, depth/layout variants, interaction/static behavior and acceptance tasks. These are Agent-facing filling instructions, not automatic variable binding. Preserve missing evidence as a limitation instead of inventing content.",
      "Applying a folder template creates an empty Page; the workflow's stages decide the content logic, then layout, visual expression and interaction for each instance. Legacy templates retain their saved document/composition for historical compatibility.",
      "Save new templates as schemaVersion 4 folder bundles containing README metadata, their guides and optional components. Publish a new version for revisions. Legacy page snapshots and document/composition inputs remain compatible.",
      "A composition part is either {type:'content', content:DOC_NODE} or {type:'template', ref:EXACT_REF, title?:TEXT}. The core pins referenced integrity. Query --view dependencies to inspect the resulting graph.",
    ],
    commands: [
      "showai catalog describe ID --kind template --project PROJECT --view guide --json",
      "showai catalog describe ID --kind template --project PROJECT --view examples --json",
      "showai template apply ID --project PROJECT --scope global --version VERSION --title 'My result' --json",
      "showai template save --project PROJECT --page PAGE --name 'Report' --version 1.0.0 --json",
      "showai template save --project PROJECT --input template-definition.json --json",
      "showai catalog describe ID --kind template --project PROJECT --view source --out template-source.json --json",
    ],
  },
  versions: {
    purpose:
      "Fork, compare, merge and explicitly promote immutable package revisions.",
    rules: [
      "Copy exact refs from catalog results; they contain kind, id, version, integrity and scope, plus projectId for project-owned revisions.",
      "Fork writes a new project revision. Merge preview is read-only; inspect conflicts before supplying a resolved editable package and a new version.",
      "Preview defaults to a conflict summary. Use --out preview.json to retain the complete editable merge candidate, or --view source to return it explicitly.",
      "Promotion to global is a deliberate local-library write: --to global is required. It does not upload anything. Project-bound MCP connections cannot promote or register shared published libraries.",
    ],
    commands: [
      "showai catalog fork --project PROJECT --input ref.json --id local-variant --version 1.0.0 --json",
      "showai catalog merge preview --project PROJECT --input merge-input.json --out merge-preview.json --json",
      "showai catalog merge resolve --project PROJECT --input resolved-merge.json --json",
      "showai catalog promote --project PROJECT --input ref.json --to global --json",
    ],
    input: {
      ref: {
        kind: "component",
        id: "COMPONENT_ID",
        version: "1.0.0",
        integrity: "EXACT_INTEGRITY",
        scope: "project",
        projectId: "PROJECT",
      },
      preview: { base: "EXACT_REF", ours: "EXACT_REF", theirs: "EXACT_REF" },
      resolve: {
        base: "EXACT_REF",
        ours: "EXACT_REF",
        theirs: "EXACT_REF",
        version: "NEW_VERSION",
        resolved: "EDITABLE_PACKAGE_FROM_REVIEWED_PREVIEW",
      },
    },
  },
  export: {
    purpose:
      "Deliver a page, selected components/regions or a static website without carrying the authoring workbench.",
    rules: [
      "For partial display, add --blocks ID,ID to html or inline export. IDs are page node attrs.id from pages read, not catalog component IDs. A selected container includes its entire subtree; multiple selections keep page order and shared ancestors without duplication.",
      "Partial exports default to reading presentation, hide the page title, and include only selected content, necessary ancestor containers and referenced runtimes. Use --presentation spatial explicitly to retain whiteboard positioning. Unknown, empty or duplicate IDs and site selections are rejected.",
      "After saving edits to the complete page with the current hash, show only the relevant blocks when the user asks for a focused result or an automation updates progress. Export selection does not change the stored page. The companion .showai.json is a partial projection: do not use it to replace the full page.",
      "Full-page presentation defaults to spatial: all regions share an infinite whiteboard. --presentation reading renders responsive reading order; full-page exports retain the full v2 layout and views in editable source.",
      "bundled is the default: reader, content and exact component runtimes are included. Embedded images and files travel with the page; web addresses stay as addresses that readers load online (result onlineResources); linked local files are embedded or keep only their names as the packaging plan chooses (result localResources and packaging list each item).",
      "remote requires previously verified published component locators and network access when reading. It does not implicitly upload or publish components.",
      "inline must use bundled components and fit the host's size limit. Rendering a conversation fragment requires a supported host display surface; MCP alone does not supply one.",
      "Deliver successfully saved work through the installed host adapter. Connections offering card_present use original-Page cards for both creation and edits. For an explicit inline reading preview, use page_present. Without a card tool, use an available reader, file, or confirmed link. Honor save-only, file-only, panel-only and background requests.",
      "HTML and inline export compile the selected native component registrations and dependency closure from the software's reader source archive. G2 includes selected drawing functions and their required libraries. Site export shares the union across pages. runtime info.readerCompilation identifies page-dependencies or prebuilt compatibility mode. Try complete inline first, and judge the 1 MB limit by final compressed bytes. If still oversized, export meaningful blocks and link complete HTML. Preserve one source page.",
      "Every published Page has a stable bookmark. index.html keeps the published home while that Page is included. A whole-project site omits archived pages. Existing deliverables require explicit --overwrite. Export outside authoring sources or into the selected project's exports directory.",
      "Pages using files of this device (guide datasets) stop with CONFIRMATION_REQUIRED and details.packaging (each item's size, choices and blocks) before anything is written. Show the items to the person and export again with --packaging DECISIONS.json (MCP packaging {itemId: choice}); --external-data embed (MCP externalData:'embed') carries everything that fits. The export does not update with the files.",
    ],
    commands: [
      "showai export --project PROJECT --page PAGE --format html --components bundled --out ./report.html --json",
      "showai export --project PROJECT --page PAGE --format inline --components bundled --out ./report-inline.html --json",
      "showai export --project PROJECT --page PAGE --blocks PROGRESS_BLOCK_ID --format inline --out ./progress-inline.html --overwrite --json",
      "showai export --project PROJECT --page PAGE --blocks CHART_BLOCK_ID,METRICS_BLOCK_ID --format html --out ./selected.html --json",
      "showai export --project PROJECT --format site --components remote --out ./site --json",
    ],
  },
  publish: {
    purpose:
      "Prepare immutable publication files, then explicitly verify and register a hosted release.",
    rules: [
      "prepare writes a local publication directory. It does not upload files or make them public.",
      "Upload the prepared directory to your chosen static host as a separate, explicitly requested operation. Keep exact versioned files immutable.",
      "verify fetches the supplied manifest and exact runtime bytes, checks integrity, then registers the release in the local shared published library. register is an alias for this same verification, not a bypass.",
      "Global promotion and published registration are only available through explicit CLI or desktop actions; project-bound MCP tools cannot mutate these shared scopes.",
    ],
    commands: [
      "showai publish prepare --project PROJECT --input publication-refs.json --out ./publication --json",
      "showai publish verify --project PROJECT --url MANIFEST_URL --json",
      "showai publish list --limit 20 --json",
      "showai export --project PROJECT --page PAGE --format html --components remote --out ./report.html --json",
    ],
    input: {
      refs: [
        {
          kind: "component",
          id: "COMPONENT_ID",
          version: "VERSION",
          integrity: "EXACT_INTEGRITY",
          scope: "global",
        },
      ],
    },
  },
  import: {
    purpose:
      "Import content from other apps (a file, a folder or a zip) and add an importer for a new format.",
    rules: [
      "An import plans before it writes. The plan names the importer, the destination, the folders, pages, databases and attachments it will create and every warning (content kept as text, links that leave the export, files no page uses, rows or columns over the database limits). Show the plan to the person; write only after they agree. The run saves folders, datasets and then each page in its own transaction, so a page is complete or absent; the report lists created counts and problems (each item not written with its reason), folderId and undo {folders, pages}: deleting those moves the whole import to the trash.",
      'Built-in importers: notion reads Notion\'s "Markdown & CSV" export (the downloaded zip, nested Part zips or the unzipped folder; also folders of Markdown files): pages with subpages become a folder holding the page and its children, links between exported pages (relative or notion.so) become page links, each CSV database becomes a database component bound to a dataset with typed columns (multi-select as multiSelect; a relation to the row pages of one exported database as a relation column of record ids, otherwise the related titles as text; formulas and rollups as their exported values) and a page column to its row pages. Duplicate titles use page IDs or matching exported properties. Uncertain links stay empty and both records and detail pages are kept. Images, video, audio and PDF attachments are embedded within the resource limits. word reads .docx: headings, bold/italic/underline/strike/code, links, nested lists, tables with merged cells, images, footnotes and editable inline and display equations. Unsupported equations keep their Office Math XML. Conversion notes appear in dry-run warnings and in plan.warnings on the import receipt. Comments are reported and left out. markdown reads .md/.markdown/.txt and ShowAI .html/.showai.json exports, one page per file.',
      "Without importer the most confident importer is chosen (plan.candidates lists the scores); name one to override it.",
      'Add a format with a contributed importer: a folder with importer.json {format:"showai-importer", id, name, version, description, extensions:[".ext"], folders?} and importer.js. The script runs in the same QuickJS sandbox as dataset transforms (no files, network, timers or host objects; 256 MiB memory, 20 s, 64 MiB output). It defines function convert(input) and optionally function detect(input) returning 0–1. input is {name, kind:"file"|"files"|"folder"|"zip", files:[{path, size, text?}]}; text is present for UTF-8 files up to 4 MiB (32 MiB in all), detect receives no text. A project importer hides a library importer with its id; built-in ids cannot be reused.',
      "convert returns the bundle every importer returns: {title?, folders?:[{key, title, parent?}], pages:[{key, title, parent?, blocks:[{kind, data}]}], datasets?:[{key, name, value}], warnings?:[{source?, message}]}. blocks are catalog component instances exactly as page_create blocks takes them (text with format markdown, callout, toggle, image, bookmark, video, audio, pdf, database, any custom component); each is checked by its component's contract when saved. parent names a folder key.",
      "Inside block data and dataset values, write references as placeholders the import replaces: showai-import:page/KEY (a page link, also inside Markdown links), showai-import:folder/KEY (a folder id, e.g. a database page column folder), showai-import:dataset/KEY (e.g. $binding.dataset) and showai-import:file/PATH (an input file embedded as a data URL: images, video, audio, PDF). Encode KEY and PATH with encodeURIComponent. A reference to something missing is left empty and reported.",
      "The Notion block and property mapping lives in one table (NOTION_BLOCKS, NOTION_PROPERTY_COLUMNS in src/core/importers/notion-mapping.ts); a contributed importer can instead target any component in the catalog.",
    ],
    commands: [
      "showai import ./Export-abc.zip --project PROJECT --dry-run --json",
      "showai import ./Export-abc.zip --project PROJECT --folder FOLDER --json",
      "showai import ./report.docx --project PROJECT --json",
      "showai importers list --project PROJECT --json",
      "showai importers save ./opml-importer --scope global --json",
      "showai importers remove opml --scope global --json",
    ],
  },
  migrations: {
    purpose:
      "Recent changes of MCP tool names and arguments, and how calls in an earlier shape are handled.",
    rules: [
      "Calls in an earlier tool shape listed in input.changes still run: ShowAI translates them to the current tool and adds migration {from, use:{tool, arguments}, changes} to the result. Switch to migration.use; the translation is a compatibility aid, not a second interface.",
      "Unknown arguments, a missing or unknown action and invalid values return INVALID_ARGUMENTS with unexpected, issues, expected {required, optional} and, for action tools, actions. An unknown tool returns UNKNOWN_TOOL with similar tool names. The connected tool's live inputSchema is authoritative over any document or memory.",
      "Arguments that read or write files on the device running ShowAI (page_read out, page_diff out, page_apply operationsFile, dataset_write valueFile/operationsFile, component_save directory) exist only on local connections; hosted connections reject them with an explicit message.",
    ],
    commands: [],
    input: { changes: TOOL_CHANGES },
  },
};

export function getGuide(topic?: string) {
  if (!topic)
    return {
      purpose:
        "ShowAI turns project content into interactive pages. Read one guide only when its operation is needed.",
      topics: GUIDE_TOPICS.map((name) => ({
        topic: name,
        purpose: guides[name].purpose,
        next: `showai guide ${name} --json`,
      })),
    };
  if (!GUIDE_TOPICS.includes(topic as GuideTopic))
    throw new Error(
      `Unknown guide '${topic}'. Available topics: ${GUIDE_TOPICS.join(", ")}.`,
    );
  return { topic, ...guides[topic as GuideTopic] };
}
