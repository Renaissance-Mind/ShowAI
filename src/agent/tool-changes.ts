export const TOOL_CHANGES: {
  date: string;
  version: string;
  before: string;
  now: string;
}[] = [
  {
    date: "2026-12-01",
    version: "unreleased",
    before: "page_apply and page_save advertised baseRevision as optional on versioned libraries.",
    now: "Versioned MCP writes require baseHash and baseRevision. A local stdio connection can complete an older call from its own unambiguous page_read for that Page and hash. File libraries accept hash-only writes. Hosted HTTP write receipts identify the synchronized Page and any conflict variants.",
  },
  {
    date: "2026-11-22",
    version: "0.12.0",
    before: "Conversation previews required component kinds or source packages.",
    now: "show_component accepts original HTML or an ordered list of HTML visuals without catalog lookup. component_save supports a parameterized .html entry with a distinct alternate example. Existing kind/data, blocks and live calls retain their contracts.",
  },
  {
    date: "2026-11-21",
    version: "0.12.0",
    before: "showai_capabilities always returned the full connection report.",
    now: "Optional view=presentation returns presentation.declaredHostDisplay and presentation.show.maxComponents on stdio and HTTP. Omit view or use full for the existing report.",
  },
  {
    date: "2026-11-21",
    version: "0.12.0",
    before: "public_catalog_list returned detailed entries with signatures and scenarios.",
    now: "Optional view=compact returns columns and rows with one scenario per entry. Omit limit and cursor for the complete index. Existing calls keep their detailed response and cursors.",
  },
  {
    date: "2026-11-20",
    version: "0.12.0",
    before: "The original local card_present targets used projectId, pageId and optional blockId.",
    now: "Each target also accepts an optional description. The result includes the Page breadcrumb. Optional top-level adjustSpacing enables a live editor. Existing single and grouped calls retain their targets and order.",
  },
  {
    date: "2026-11-17",
    version: "0.12.0",
    before: "guide MCP tool and mandatory guide-first discovery",
    now: "Read the installed ShowAI Skills and their bundled operation formats. The guide MCP tool has been removed; catalog guide views and the operator CLI guide remain available. showai_capabilities reports connection capabilities without workflow instructions.",
  },
  {
    date: "2026-11-16",
    version: "0.12.0",
    before: "show_component only returns complete presentations",
    now: "Optional live:true with local MCP Apps adds stable viewId/revision; show_component_update/read/close operate on the same temporary view. Omitted live retains existing behavior. No old call translation is required.",
  },
  {
    date: "2026-11-16",
    version: "0.12.0",
    before: "page_read image/html: only full-height capture",
    now: 'page_read adds capture:"viewport"|"full" (default full), scrollToBlockId and inspect:{layout:true,blockIds?}. Old calls keep their full capture; no translation required.',
  },
  ...(
    [
      ["dataset_list", 'dataset_read {action:"list"}'],
      [
        "dataset_read {datasetId,path?}",
        'dataset_read {action:"read",datasetId,path?}',
      ],
      ["dataset_create", 'dataset_write {action:"create",...}'],
      ["dataset_apply", 'dataset_write {action:"apply",...}'],
      ["dataset_link", 'dataset_write {action:"link",...}'],
      ["folders_list", 'organization_read {action:"folders"}'],
      ["folder_create", 'organization_update {action:"create_folder",...}'],
      ["folder_update", 'organization_update {action:"update_folder",...}'],
      ["project_update", 'organization_update {action:"update_project",...}'],
      ["directory_sort", 'organization_update {action:"sort",...}'],
      ["entry_move", 'organization_update {action:"move",...}'],
      ["sidebar_read", 'organization_read {action:"sidebar"}'],
      [
        "sidebar_group_create",
        'organization_update {action:"create_group",...}',
      ],
      [
        "sidebar_group_update",
        'organization_update {action:"update_group",...}',
      ],
      [
        "sidebar_project_move",
        'organization_update {action:"move_project",...}',
      ],
      ["drafts_list", 'draft_read {action:"list",...}'],
      ["draft_read {draftId}", 'draft_read {action:"read",draftId}'],
      ["draft_save", 'draft_write {action:"save",...}'],
      ["draft_complete", 'draft_write {action:"complete",...}'],
      ["workspace_conflicts", 'workspace_conflict {action:"list"}'],
      ["workspace_conflict {id}", 'workspace_conflict {action:"read",id}'],
      [
        "workspace_resolve {id,resolution}",
        'workspace_resolve {action:"resolve",id,resolution}',
      ],
      [
        "workspace_recover_package {conflictId,clientId}",
        'workspace_resolve {action:"recover_package",id,clientId}',
      ],
      ["catalog_fork", 'catalog_version {action:"fork",...}'],
      ["catalog_merge_resolve", 'catalog_version {action:"merge",...}'],
      [
        "component_import {directory}",
        "component_save {directory,legacy:true}",
      ],
      [
        "board_read tilePixels/overlapPixels/maxImages/pageLimit/elementLimit/margin/imageScope/theme",
        "removed: board_read uses fixed capture settings (ignored when sent)",
      ],
      ["page_read out/overwrite", "removed on every connection"],
    ] as const
  ).map(([before, now]) => ({
    date: "2026-10-23",
    version: "0.10.0",
    before,
    now,
  })),
  ...(
    [
      [
        "page_read out/overwrite",
        "restored on local connections: writes the read to a file and returns its path, sha256, hash and revision",
      ],
      [
        "page_apply operations only inline",
        "page_apply operationsFile (local): a JSON file with the operations array",
      ],
      [
        "dataset_write value/operations only inline",
        "dataset_write valueFile / operationsFile (local)",
      ],
      [
        "component_save directory for legacy packages only",
        "component_save directory for any package (manifest.documentation required unless legacy:true)",
      ],
      [
        'dataset_read {action:"read"} returns the whole value',
        "dataset_read read also takes sinceHash (record-level changes, paged with offset/limit) and out (local)",
      ],
      [
        "catalog_describe view source only inline",
        "catalog_describe view source with out (local): writes the package folder for component_save directory",
      ],
      [
        "page_diff {pageId,sinceHash} with whole field values",
        "page_diff record-level entries, paged with offset/limit/nextOffset, blockIds, out (local)",
      ],
      [
        "upgrading a component: block.remove + component.insert with all props",
        'page_apply {type:"component.ref.set",blockId,version,integrity,componentId?} keeps block id and props',
      ],
    ] as const
  ).map(([before, now]) => ({
    date: "2026-10-28",
    version: "0.10.0",
    before,
    now,
  })),
];
