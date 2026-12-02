import richTextImageContent from "../components/rich-text/ImageContent.tsx?raw";
import richTextContentActions from "../components/rich-text/ContentNodeActions.tsx?raw";
import richTextTableAlignment from "../components/rich-text/table-alignment.ts?raw";
import richTextTableSelection from "../components/rich-text/table-selection.ts?raw";
import richTextExternalContent from "../components/rich-text/external-content.ts?raw";
import richTextWidgetSelection from "../components/rich-text/widget-selection.ts?raw";
import richTextAssistantSelection from "../components/rich-text/assistant-selection.ts?raw";
import richTextRangeEdit from "../components/rich-text/text-range-edit.ts?raw";
import richTextFindDisclosure from "../components/rich-text/find-disclosure.ts?raw";
import richTextImageFiles from "../components/rich-text/image-files.ts?raw";
import textSelectionModel from "../surface/text-selection-model.ts?raw";
import selectionBridge from "../components/custom/selection-bridge.ts?raw";
import selectionFrame from "../components/custom/useSelectionFrame.ts?raw";
import textSelection from "../surface/text-selection.ts?raw";
import readerState from "../surface/reader-state.ts?raw";
import richTextDropCursor from "../components/rich-text/drop-cursor-cleanup.ts?raw";
import richTextInsertion from "../components/rich-text/component-insertion.ts?raw";
import richTextNodeViews from "../components/rich-text/NodeViews.tsx?raw";
import richTextContainerNodeView from "../components/rich-text/container-node-view.ts?raw";
import richTextComponent from "../components/rich-text/RichText.tsx?raw";
import richTextLoader from "../components/rich-text/load-editor.ts?raw";
import pendingNotice from "../ui/PendingNotice.tsx?raw";
import pendingStyles from "../ui/pending.css?raw";
import delayedFlag from "../ui/delayed-flag.ts?raw";
import richTextEditor from "../components/rich-text/RichTextEditor.tsx?raw";
import richTextMentionSources from "../components/rich-text/mention-sources.ts?raw";
import titleMatchSource from "../components/title-match.ts?raw";
import mentionContractSource from "../portable/mention-contract.mjs?raw";
import retainedEditorContent from "../components/rich-text/RetainedEditorContent.tsx?raw";
import richTextFormatControls from "../components/rich-text/FormatControls.tsx?raw";
import richTextFormatCss from "../components/rich-text/format-controls.css?raw";
import richTextView from "../components/rich-text/RichTextView.tsx?raw";
import richTextStepper from "../components/rich-text/Stepper.tsx?raw";
import richTextStepperCss from "../components/rich-text/stepper.css?raw";
import highlightedCode from "../components/rich-text/HighlightedCode.tsx?raw";
import codeHighlighting from "../components/rich-text/code-highlighting.ts?raw";
import codeHighlightingCss from "../components/rich-text/code-highlighting.css?raw";
import codeBlock from "../components/rich-text/code-block.ts?raw";
import richTextTableControls from "../components/rich-text/TableControls.tsx?raw";
import richTextTableActions from "../components/rich-text/TableSelectionActions.tsx?raw";
import richTextCss from "../components/rich-text/editor.css?raw";
import richTextEnvironment from "../components/rich-text/environment.tsx?raw";
import richTextExtensions from "../components/rich-text/extensions.ts?raw";
import richTextModel from "../document/rich-text.mjs?raw";
import richTextHighlight from "../components/rich-text/reading-highlight.ts?raw";
import sharedSelectionToolbar from "../editor/SelectionToolbar.tsx?raw";
import sharedSelectionToolbarCss from "../editor/selection-toolbar.css?raw";
import toolbarPanel from "../editor/ToolbarPanel.tsx?raw";
import toolbarPanelCss from "../editor/toolbar-panel.css?raw";
import workspaceEditor from "../editor/workspace-editor.tsx?raw";
import editorNodeJson from "../editor/node-json.ts?raw";
import { g2BuiltinSources } from "./g2-builtin-sources";
import { diagramBuiltinSources } from "./diagram-builtin-sources";
import g2Exports from "../components/blocks/g2/exports-map.json";
import themeTokens from "../design/tokens.css?raw";
import themeContent from "../design/content.css?raw";
import themeControls from "../design/controls.css?raw";
import contract from "../components/blocks/primitive-contract.mjs?raw";
import nativeInkContract from "../surface/native-ink.mjs?raw";
import portableInkContract from "../surface/portable-ink.mjs?raw";
import portableInkV2 from "../surface/portable-ink-v2.mjs?raw";
import cubicInk from "../surface/cubic-ink.mjs?raw";
import cubicInkCore from "../surface/cubic-ink-core.mjs?raw";
import portableCubicClient from "../surface/portable-cubic-client.mjs?raw";
import compiledInkInput from "../surface/ink-kernel/compiled-ink-input.mjs?raw";
import compiledInk from "../surface/ink-kernel/compiled-ink.mjs?raw";
import inkStrokeKernel from "../surface/ink-kernel/ink-stroke-kernel.mjs?raw";
import inkKernelWasm from "../surface/ink-kernel/ink-kernel-wasm.mjs?raw";
import nativeBoardScene from "../surface/native-board-scene.mjs?raw";
import nativeInkPreview from "../surface/NativeInkPreview.tsx?raw";
import objectContext from "../surface/object-context.ts?raw";
import nativeInkCss from "../surface/native-ink.css?raw";
import capacity from "../portable/capacity.mjs?raw";
import ownedJson from "../portable/owned-json.mjs?raw";
import pageLinkSource from "../document/page-link.mjs?raw";
import localFilesSource from "../document/local-files.mjs?raw";
import localResourcesSource from "../components/local-resources.tsx?raw";
import pageReferencesSource from "../components/page-references.tsx?raw";
import localMediaLinkSource from "../components/custom/local-media-link.ts?raw";
import editableSource from "../datasets/editable.mjs?raw";
import sdk from "../components/blocks/sdk.tsx?raw";
import actionHost from "../components/blocks/action-host.tsx?raw";
import componentInteractions from "../components/blocks/component-interactions.tsx?raw";
import componentContentSource from "../components/blocks/component-content.tsx?raw";
import componentDefinitionSource from "../document/component-definition.mjs?raw";
import builtinComponentDefinitionsSource from "../document/builtin-component-contracts.mjs?raw";
import componentEditabilitySource from "../lib/component-editability.mjs?raw";
import componentRuntimeReact from "../components/blocks/component-runtime.tsx?raw";
import componentRuntime from "../contract/component-runtime.mjs?raw";
import componentContextSource from "../contract/component-context.mjs?raw";
import componentContractSource from "../contract/component-contract.mjs?raw";
import builtinContractsSource from "../contract/builtin-contracts.mjs?raw";
import componentStructureSource from "../document/component-structure.mjs?raw";
import manualEditing from "../components/blocks/manual-editing.ts?raw";
import gestureBoundary from "../components/blocks/GestureBoundary.tsx?raw";
import viewportLock from "../components/blocks/ViewportLock.tsx?raw";
import viewportLockCss from "../components/blocks/viewport-lock.css?raw";
import tableHover from "../components/blocks/table-hover.ts?raw";
import tableAlignment from "../components/blocks/TableAlignment.tsx?raw";
import primitives from "../components/blocks/Primitives.tsx?raw";
import comparisonMatrix from "../components/blocks/ComparisonMatrix.tsx?raw";
import statusTree from "../components/blocks/StatusTree.tsx?raw";
import experimentTracker from "../components/blocks/ExperimentTracker.tsx?raw";
import analysisCss from "../components/blocks/analysis.css?raw";
import analysisContract from "../components/blocks/analysis-contract.mjs?raw";
import scene3d from "../components/blocks/Scene3D.tsx?raw";
import scene3dCss from "../components/blocks/scene3d.css?raw";
import scene3dContract from "../components/blocks/scene3d-contract.mjs?raw";
import chart from "../components/blocks/Chart.tsx?raw";
import database from "../components/blocks/Database.tsx?raw";
import databaseBulkEdit from "../components/blocks/DatabaseBulkEdit.tsx?raw";
import databaseRecordControls from "../components/blocks/DatabaseRecordControls.tsx?raw";
import metrics from "../components/blocks/Metrics.tsx?raw";
import playground from "../components/blocks/Playground.tsx?raw";
import gallery from "../components/blocks/Gallery.tsx?raw";
import bookmark from "../components/blocks/Bookmark.tsx?raw";
import media from "../components/blocks/Media.tsx?raw";
import pdf from "../components/blocks/Pdf.tsx?raw";
import pdfEngine from "../components/blocks/pdf-engine.ts?raw";
import pdfAssets from "../components/blocks/pdf-assets.json?raw";
import references from "../components/blocks/References.tsx?raw";
import resourceEditor from "../components/blocks/ResourceEditor.tsx?raw";
import researchContract from "../components/blocks/research-contract.mjs?raw";
import researchCss from "../components/blocks/research-media.css?raw";
import math from "../document/markdown-math.mjs?raw";
import noteMarkup from "../document/note-markup.mjs?raw";
import noteBubble from "../components/blocks/note-bubble.ts?raw";
import noteCss from "../components/blocks/note.css?raw";
import noteText from "../components/blocks/NoteText.tsx?raw";
import katexCss from "../components/blocks/katex.css?raw";
import shared from "../components/blocks/shared.tsx?raw";
import helpers from "../components/blocks/helpers.ts?raw";
import css from "../components/blocks/block.css?raw";
import mindmap from "../components/blocks/Mindmap.tsx?raw";
import mindmapCss from "../components/blocks/mindmap.css?raw";
import mindmapContract from "../components/blocks/mindmap-contract.mjs?raw";
import selectionToolbar from "../editor/SelectionToolbar.tsx?raw";
import selectionToolbarCss from "../editor/selection-toolbar.css?raw";
import flowchart from "../components/blocks/Flowchart.tsx?raw";
import flowchartCss from "../components/blocks/flowchart.css?raw";
import flowchartContract from "../components/blocks/flowchart-contract.mjs?raw";
import multiLevelView from "../components/blocks/MultiLevelView.tsx?raw";
import multiLevelViewCss from "../components/blocks/multi-level-view.css?raw";
import multiLevelViewContract from "../components/blocks/multi-level-view-contract.mjs?raw";
import multiLevelViewMessages from "../i18n/messages/multiLevelView.ts?raw";
import icons from "../ui/icons.ts?raw";
import expandableSearch from "../components/ExpandableSearch.tsx?raw";
import expandableSearchCss from "../components/expandable-search.css?raw";
import slashMenuItems from "../components/SlashMenuItems.tsx?raw";
import slashMenuModel from "../components/slash-menu-model.ts?raw";
import i18nCore from "../i18n/index.ts?raw";
import i18nReact from "../i18n/react.ts?raw";
import i18n_blockHelpers from "../i18n/messages/blockHelpers.ts?raw";
import i18n_blocks from "../i18n/messages/blocks.ts?raw";
import i18n_chart from "../i18n/messages/chart.ts?raw";
import i18n_common from "../i18n/messages/common.ts?raw";
import i18n_database from "../i18n/messages/database.ts?raw";
import i18n_diagram from "../i18n/messages/diagram.ts?raw";
import i18n_editor from "../i18n/messages/editor.ts?raw";
import i18n_flowchart from "../i18n/messages/flowchart.ts?raw";
import i18n_g2 from "../i18n/messages/g2.ts?raw";
import i18n_gallery from "../i18n/messages/gallery.ts?raw";
import i18n_media from "../i18n/messages/media.ts?raw";
import i18n_metrics from "../i18n/messages/metrics.ts?raw";
import i18n_mindmap from "../i18n/messages/mindmap.ts?raw";
import i18n_nativeInk from "../i18n/messages/nativeInk.ts?raw";
import i18n_pdf from "../i18n/messages/pdf.ts?raw";
import i18n_playground from "../i18n/messages/playground.ts?raw";
import i18n_primitives from "../i18n/messages/primitives.ts?raw";
import i18n_references from "../i18n/messages/references.ts?raw";
import i18n_resourceEditor from "../i18n/messages/resourceEditor.ts?raw";
import i18n_richText from "../i18n/messages/richText.ts?raw";
import i18n_richTextNotes from "../i18n/messages/richTextNotes.ts?raw";
import i18n_slashMenu from "../i18n/messages/slashMenu.ts?raw";
import i18n_search from "../i18n/messages/search.ts?raw";
import i18n_analysis from "../i18n/messages/analysis.ts?raw";
import i18n_scene3d from "../i18n/messages/scene3d.ts?raw";
import src_InlineMarkup_tsx from "../components/blocks/InlineMarkup.tsx?raw";
import src_inline_markup_mjs from "../components/blocks/inline-markup.mjs?raw";
import src_database_contract_mjs from "../components/blocks/database-contract.mjs?raw";
import src_database_calendar_css from "../components/blocks/database-calendar.css?raw";
import src_DatabaseCalendar_tsx from "../components/blocks/DatabaseCalendar.tsx?raw";
import src_database_views_ts from "../components/blocks/database-views.ts?raw";
import src_database_reorder_ts from "../components/blocks/database-reorder.ts?raw";
import src_database_column_resize_ts from "../components/blocks/database-column-resize.ts?raw";
import src_database_view_motion_ts from "../components/blocks/database-view-motion.ts?raw";
import src_database_records_ts from "../components/blocks/database-records.ts?raw";
import src_database_host_ts from "../components/blocks/database-host.ts?raw";
import src_database_derived_ts from "../components/blocks/database-derived.ts?raw";
import src_database_field_ui_tsx from "../components/blocks/database-field-ui.tsx?raw";
import src_database_fields_css from "../components/blocks/database-fields.css?raw";
import src_DatabaseQueryEditor_tsx from "../components/blocks/DatabaseQueryEditor.tsx?raw";
import src_DatabaseViews_tsx from "../components/blocks/DatabaseViews.tsx?raw";
import src_value_types_mjs from "../datasets/value-types.mjs?raw";
import src_record_query_mjs from "../datasets/record-query.mjs?raw";
import src_derived_fields_mjs from "../datasets/derived-fields.mjs?raw";
import i18n_databaseFields from "../i18n/messages/databaseFields.ts?raw";
import src_page_links_ts from "../components/page-links.ts?raw";
import src_playground_contract_mjs from "../components/blocks/playground-contract.mjs?raw";
import src_playground_css from "../components/blocks/playground.css?raw";
import src_i18n_messages_eventTimeline_ts from "../i18n/messages/eventTimeline.ts?raw";
import src_i18n_messages_pageMention_ts from "../i18n/messages/pageMention.ts?raw";
import src_i18n_messages_mentions_ts from "../i18n/messages/mentions.ts?raw";
import src_event_timeline_contract_mjs from "../components/blocks/event-timeline-contract.mjs?raw";
import src_event_timeline_css from "../components/blocks/event-timeline.css?raw";
import src_EventTimeline_tsx from "../components/blocks/EventTimeline.tsx?raw";
import src_page_mention_contract_mjs from "../components/blocks/page-mention-contract.mjs?raw";
import src_page_mention_css from "../components/blocks/page-mention.css?raw";
import src_DateMention_tsx from "../components/blocks/DateMention.tsx?raw";
import src_Backlinks_tsx from "../components/blocks/Backlinks.tsx?raw";
import src_i18n_messages_waterfall_ts from "../i18n/messages/waterfall.ts?raw";
import src_waterfall_css from "../components/blocks/waterfall.css?raw";
import src_Waterfall_tsx from "../components/blocks/Waterfall.tsx?raw";
import src_i18n_messages_roadmap_ts from "../i18n/messages/roadmap.ts?raw";
import src_plan_contract_mjs from "../components/blocks/plan-contract.mjs?raw";
import src_roadmap_css from "../components/blocks/roadmap.css?raw";
import src_Roadmap_tsx from "../components/blocks/Roadmap.tsx?raw";
import src_i18n_messages_cardGrid_ts from "../i18n/messages/cardGrid.ts?raw";
import src_card_grid_css from "../components/blocks/card-grid.css?raw";
import src_CardGrid_tsx from "../components/blocks/CardGrid.tsx?raw";
import src_i18n_messages_structureBrowser_ts from "../i18n/messages/structureBrowser.ts?raw";
import src_doc_browse_contract_mjs from "../components/blocks/doc-browse-contract.mjs?raw";
import src_structure_browser_css from "../components/blocks/structure-browser.css?raw";
import src_StructureBrowser_tsx from "../components/blocks/StructureBrowser.tsx?raw";
import src_i18n_messages_commandReference_ts from "../i18n/messages/commandReference.ts?raw";
import src_command_reference_css from "../components/blocks/command-reference.css?raw";
import src_CommandReference_tsx from "../components/blocks/CommandReference.tsx?raw";
import src_i18n_messages_stepGuide_ts from "../i18n/messages/stepGuide.ts?raw";
import src_step_guide_css from "../components/blocks/step-guide.css?raw";
import src_StepGuide_tsx from "../components/blocks/StepGuide.tsx?raw";
import src_doc_reference_contract_mjs from "../components/blocks/doc-reference-contract.mjs?raw";
import src_i18n_messages_layerDiagram_ts from "../i18n/messages/layerDiagram.ts?raw";
import src_layer_diagram_css from "../components/blocks/layer-diagram.css?raw";
import src_LayerDiagram_tsx from "../components/blocks/LayerDiagram.tsx?raw";
import src_step_walkthrough_css from "../components/blocks/step-walkthrough.css?raw";
import src_StepWalkthrough_tsx from "../components/blocks/StepWalkthrough.tsx?raw";
import src_walkthrough_contract from "../components/blocks/walkthrough-contract.mjs?raw";
import i18n_stepWalkthrough from "../i18n/messages/stepWalkthrough.ts?raw";
import src_i18n_messages_sequenceDiagram_ts from "../i18n/messages/sequenceDiagram.ts?raw";
import src_doc_diagrams_contract_mjs from "../components/blocks/doc-diagrams-contract.mjs?raw";
import src_sequence_diagram_css from "../components/blocks/sequence-diagram.css?raw";
import src_SequenceDiagram_tsx from "../components/blocks/SequenceDiagram.tsx?raw";
import src_drawing_palette_css from "../components/blocks/drawing-palette.css?raw";
import src_svg_contract_mjs from "../components/blocks/svg-contract.mjs?raw";
import src_svg_sanitize_ts from "../components/blocks/svg-sanitize.ts?raw";
import src_svg_css from "../components/blocks/svg.css?raw";
import src_Svg_tsx from "../components/blocks/Svg.tsx?raw";
import src_i18n_messages_svg_ts from "../i18n/messages/svg.ts?raw";
import src_mechanism_contract_mjs from "../components/blocks/mechanism-contract.mjs?raw";
import src_mechanism_diagram_css from "../components/blocks/mechanism-diagram.css?raw";
import src_MechanismDiagram_tsx from "../components/blocks/MechanismDiagram.tsx?raw";
import src_i18n_messages_mechanismDiagram_ts from "../i18n/messages/mechanismDiagram.ts?raw";

// Component frames have no source runtime, so a captured value only has to be
// an independent frozen JSON copy; the SDK gets this stand-in instead of the
// host's ownership registry.
const frameSourceRuntime = `export function ownSourceValue(value) {
  const copy = JSON.parse(JSON.stringify(value));
  const freeze = (item) => {
    if (item && typeof item === "object" && !Object.isFrozen(item)) {
      for (const key of Object.keys(item)) freeze(item[key]);
      Object.freeze(item);
    }
    return item;
  };
  return freeze(copy);
}
`;
const sources: Record<string, string> = {
  ...g2BuiltinSources,
  ...diagramBuiltinSources,
  "rich-text/ImageContent.tsx": richTextImageContent,
  "rich-text/ContentNodeActions.tsx": richTextContentActions,
  "rich-text/table-alignment.ts": richTextTableAlignment,
  "rich-text/table-selection.ts": richTextTableSelection,
  "rich-text/external-content.ts": richTextExternalContent,
  "rich-text/widget-selection.ts": richTextWidgetSelection,
  "rich-text/assistant-selection.ts": richTextAssistantSelection,
  "rich-text/text-range-edit.ts": richTextRangeEdit,
  "rich-text/find-disclosure.ts": richTextFindDisclosure,
  "rich-text/image-files.ts": richTextImageFiles,
  "surface/text-selection-model.ts": textSelectionModel,
  "custom/selection-bridge.ts": selectionBridge,
  "custom/useSelectionFrame.ts": selectionFrame,
  "surface/text-selection.ts": textSelection,
  "surface/reader-state.ts": readerState,
  "rich-text/drop-cursor-cleanup.ts": richTextDropCursor,
  "rich-text/component-insertion.ts": richTextInsertion,
  "rich-text/NodeViews.tsx": richTextNodeViews,
  "rich-text/container-node-view.ts": richTextContainerNodeView,
  "rich-text/RichText.tsx": richTextComponent,
  "rich-text/load-editor.ts": richTextLoader,
  "ui/PendingNotice.tsx": pendingNotice,
  "ui/pending.css": pendingStyles,
  "ui/delayed-flag.ts": delayedFlag,
  "rich-text/RichTextEditor.tsx": richTextEditor,
  "rich-text/mention-sources.ts": richTextMentionSources,
  "title-match.ts": titleMatchSource,
  "rich-text/RetainedEditorContent.tsx": retainedEditorContent,
  "rich-text/FormatControls.tsx": richTextFormatControls,
  "rich-text/format-controls.css": richTextFormatCss,
  "rich-text/RichTextView.tsx": richTextView,
  "rich-text/Stepper.tsx": richTextStepper,
  "rich-text/stepper.css": richTextStepperCss,
  "rich-text/HighlightedCode.tsx": highlightedCode,
  "rich-text/code-highlighting.ts": codeHighlighting,
  "rich-text/code-highlighting.css": codeHighlightingCss,
  "rich-text/code-block.ts": codeBlock,
  "rich-text/TableControls.tsx": richTextTableControls,
  "rich-text/TableSelectionActions.tsx": richTextTableActions,
  "rich-text/editor.css": richTextCss,
  "rich-text/environment.tsx": richTextEnvironment,
  "rich-text/extensions.ts": richTextExtensions,
  "document/rich-text.mjs": richTextModel,
  "rich-text/reading-highlight.ts": richTextHighlight,
  "editor/SelectionToolbar.tsx": sharedSelectionToolbar,
  "editor/selection-toolbar.css": sharedSelectionToolbarCss,
  "editor/ToolbarPanel.tsx": toolbarPanel,
  "editor/toolbar-panel.css": toolbarPanelCss,
  "editor/workspace-editor.tsx": workspaceEditor,
  "editor/node-json.ts": editorNodeJson,
  "icons.ts": icons,
  "ExpandableSearch.tsx": expandableSearch,
  "expandable-search.css": expandableSearchCss,
  "SlashMenuItems.tsx": slashMenuItems,
  "slash-menu-model.ts": slashMenuModel,
  "primitive-contract.mjs": contract,
  "native-ink.mjs": nativeInkContract,
  "portable-ink.mjs": portableInkContract,
  "portable-ink-v2.mjs": portableInkV2,
  "cubic-ink.mjs": cubicInk,
  "cubic-ink-core.mjs": cubicInkCore,
  "portable-cubic-client.mjs": portableCubicClient,
  "ink-kernel/compiled-ink-input.mjs": compiledInkInput,
  "ink-kernel/compiled-ink.mjs": compiledInk,
  "ink-kernel/ink-stroke-kernel.mjs": inkStrokeKernel,
  "ink-kernel/ink-kernel-wasm.mjs": inkKernelWasm,
  "native-board-scene.mjs": nativeBoardScene,
  "NativeInkPreview.tsx": nativeInkPreview,
  "object-context.ts": objectContext,
  "surface/source-runtime.ts": frameSourceRuntime,
  "native-ink.css": nativeInkCss,
  "capacity.mjs": capacity,
  "owned-json.mjs": ownedJson,
  "document/page-link.mjs": pageLinkSource,
  "mention-contract.mjs": mentionContractSource,
  "document/local-files.mjs": localFilesSource,
  "local-resources.tsx": localResourcesSource,
  "page-references.tsx": pageReferencesSource,
  "custom/local-media-link.ts": localMediaLinkSource,
  "editable.mjs": editableSource,
  "document/component-definition.mjs": componentDefinitionSource,
  "document/builtin-component-contracts.mjs": builtinComponentDefinitionsSource,
  "lib/component-editability.mjs": componentEditabilitySource,
  "sdk.tsx": sdk,
  "action-host.tsx": actionHost,
  "component-interactions.tsx": componentInteractions,
  "component-runtime.tsx": componentRuntimeReact,
  "component-content.tsx": componentContentSource,
  "contract/component-runtime.mjs": componentRuntime,
  "contract/component-context.mjs": componentContextSource,
  "contract/component-contract.mjs": componentContractSource,
  "contract/builtin-contracts.mjs": builtinContractsSource,
  "document/component-structure.mjs": componentStructureSource,
  "manual-editing.ts": manualEditing,
  "GestureBoundary.tsx": gestureBoundary,
  "ViewportLock.tsx": viewportLock,
  "viewport-lock.css": viewportLockCss,
  "Primitives.tsx": primitives,
  "TableAlignment.tsx": tableAlignment,
  "table-hover.ts": tableHover,
  "ComparisonMatrix.tsx": comparisonMatrix,
  "StatusTree.tsx": statusTree,
  "ExperimentTracker.tsx": experimentTracker,
  "analysis.css": analysisCss,
  "analysis-contract.mjs": analysisContract,
  "Scene3D.tsx": scene3d,
  "scene3d.css": scene3dCss,
  "scene3d-contract.mjs": scene3dContract,
  "Chart.tsx": chart,
  "Database.tsx": database,
  "DatabaseBulkEdit.tsx": databaseBulkEdit,
  "DatabaseRecordControls.tsx": databaseRecordControls,
  "Metrics.tsx": metrics,
  "Playground.tsx": playground,
  "Gallery.tsx": gallery,
  "Bookmark.tsx": bookmark,
  "Media.tsx": media,
  "Pdf.tsx": pdf,
  "pdf-engine.ts": pdfEngine,
  "pdf-assets.json": pdfAssets,
  "References.tsx": references,
  "ResourceEditor.tsx": resourceEditor,
  "research-contract.mjs": researchContract,
  "research-media.css": researchCss,
  "document/markdown-math.mjs": math,
  "document/note-markup.mjs": noteMarkup,
  "note-bubble.ts": noteBubble,
  "note.css": noteCss,
  "NoteText.tsx": noteText,
  "katex.css": katexCss,
  "shared.tsx": shared,
  "helpers.ts": helpers,
  "block.css": css,
  "Mindmap.tsx": mindmap,
  "mindmap.css": mindmapCss,
  "mindmap-contract.mjs": mindmapContract,
  "SelectionToolbar.tsx": selectionToolbar,
  "selection-toolbar.css": selectionToolbarCss,
  "Flowchart.tsx": flowchart,
  "MultiLevelView.tsx": multiLevelView,
  "multi-level-view.css": multiLevelViewCss,
  "multi-level-view-contract.mjs": multiLevelViewContract,
  "i18n/messages/multiLevelView.ts": multiLevelViewMessages,
  "flowchart.css": flowchartCss,
  "flowchart-contract.mjs": flowchartContract,
  "theme.css": `${themeTokens}\n${themeContent}\n${themeControls}`,
  // Built-in blocks read their catalogs from here; each compiled component
  // keeps its own copy of the i18n core, which starts in the host's language.
  "i18n/index.ts": i18nCore,
  "i18n/react.ts": i18nReact,
  "i18n/messages/blockHelpers.ts": i18n_blockHelpers,
  "i18n/messages/blocks.ts": i18n_blocks,
  "i18n/messages/chart.ts": i18n_chart,
  "i18n/messages/common.ts": i18n_common,
  "i18n/messages/database.ts": i18n_database,
  "i18n/messages/diagram.ts": i18n_diagram,
  "i18n/messages/editor.ts": i18n_editor,
  "i18n/messages/flowchart.ts": i18n_flowchart,
  "i18n/messages/g2.ts": i18n_g2,
  "i18n/messages/gallery.ts": i18n_gallery,
  "i18n/messages/media.ts": i18n_media,
  "i18n/messages/metrics.ts": i18n_metrics,
  "i18n/messages/mindmap.ts": i18n_mindmap,
  "i18n/messages/nativeInk.ts": i18n_nativeInk,
  "i18n/messages/pdf.ts": i18n_pdf,
  "i18n/messages/playground.ts": i18n_playground,
  "i18n/messages/primitives.ts": i18n_primitives,
  "i18n/messages/references.ts": i18n_references,
  "i18n/messages/resourceEditor.ts": i18n_resourceEditor,
  "i18n/messages/richText.ts": i18n_richText,
  "i18n/messages/richTextNotes.ts": i18n_richTextNotes,
  "i18n/messages/slashMenu.ts": i18n_slashMenu,
  "i18n/messages/search.ts": i18n_search,
  "i18n/messages/analysis.ts": i18n_analysis,
  "i18n/messages/scene3d.ts": i18n_scene3d,
  "InlineMarkup.tsx": src_InlineMarkup_tsx,
  "inline-markup.mjs": src_inline_markup_mjs,
  "database-contract.mjs": src_database_contract_mjs,
  "database-calendar.css": src_database_calendar_css,
  "DatabaseCalendar.tsx": src_DatabaseCalendar_tsx,
  "database-views.ts": src_database_views_ts,
  "database-reorder.ts": src_database_reorder_ts,
  "database-column-resize.ts": src_database_column_resize_ts,
  "database-view-motion.ts": src_database_view_motion_ts,
  "database-records.ts": src_database_records_ts,
  "database-host.ts": src_database_host_ts,
  "database-derived.ts": src_database_derived_ts,
  "database-field-ui.tsx": src_database_field_ui_tsx,
  "database-fields.css": src_database_fields_css,
  "DatabaseQueryEditor.tsx": src_DatabaseQueryEditor_tsx,
  "DatabaseViews.tsx": src_DatabaseViews_tsx,
  "value-types.mjs": src_value_types_mjs,
  "record-query.mjs": src_record_query_mjs,
  "derived-fields.mjs": src_derived_fields_mjs,
  "i18n/messages/databaseFields.ts": i18n_databaseFields,
  "page-links.ts": src_page_links_ts,
  "playground-contract.mjs": src_playground_contract_mjs,
  "playground.css": src_playground_css,
  "i18n/messages/eventTimeline.ts": src_i18n_messages_eventTimeline_ts,
  "i18n/messages/pageMention.ts": src_i18n_messages_pageMention_ts,
  "i18n/messages/mentions.ts": src_i18n_messages_mentions_ts,
  "event-timeline-contract.mjs": src_event_timeline_contract_mjs,
  "event-timeline.css": src_event_timeline_css,
  "EventTimeline.tsx": src_EventTimeline_tsx,
  "page-mention-contract.mjs": src_page_mention_contract_mjs,
  "page-mention.css": src_page_mention_css,
  "DateMention.tsx": src_DateMention_tsx,
  "Backlinks.tsx": src_Backlinks_tsx,
  "i18n/messages/waterfall.ts": src_i18n_messages_waterfall_ts,
  "waterfall.css": src_waterfall_css,
  "Waterfall.tsx": src_Waterfall_tsx,
  "i18n/messages/roadmap.ts": src_i18n_messages_roadmap_ts,
  "plan-contract.mjs": src_plan_contract_mjs,
  "roadmap.css": src_roadmap_css,
  "Roadmap.tsx": src_Roadmap_tsx,
  "i18n/messages/cardGrid.ts": src_i18n_messages_cardGrid_ts,
  "card-grid.css": src_card_grid_css,
  "CardGrid.tsx": src_CardGrid_tsx,
  "i18n/messages/structureBrowser.ts": src_i18n_messages_structureBrowser_ts,
  "doc-browse-contract.mjs": src_doc_browse_contract_mjs,
  "structure-browser.css": src_structure_browser_css,
  "StructureBrowser.tsx": src_StructureBrowser_tsx,
  "i18n/messages/commandReference.ts": src_i18n_messages_commandReference_ts,
  "command-reference.css": src_command_reference_css,
  "CommandReference.tsx": src_CommandReference_tsx,
  "i18n/messages/stepGuide.ts": src_i18n_messages_stepGuide_ts,
  "step-guide.css": src_step_guide_css,
  "StepGuide.tsx": src_StepGuide_tsx,
  "doc-reference-contract.mjs": src_doc_reference_contract_mjs,
  "i18n/messages/layerDiagram.ts": src_i18n_messages_layerDiagram_ts,
  "layer-diagram.css": src_layer_diagram_css,
  "LayerDiagram.tsx": src_LayerDiagram_tsx,
  "step-walkthrough.css": src_step_walkthrough_css,
  "StepWalkthrough.tsx": src_StepWalkthrough_tsx,
  "walkthrough-contract.mjs": src_walkthrough_contract,
  "i18n/messages/stepWalkthrough.ts": i18n_stepWalkthrough,
  "i18n/messages/sequenceDiagram.ts": src_i18n_messages_sequenceDiagram_ts,
  "doc-diagrams-contract.mjs": src_doc_diagrams_contract_mjs,
  "sequence-diagram.css": src_sequence_diagram_css,
  "SequenceDiagram.tsx": src_SequenceDiagram_tsx,
  "drawing-palette.css": src_drawing_palette_css,
  "svg-contract.mjs": src_svg_contract_mjs,
  "svg-sanitize.ts": src_svg_sanitize_ts,
  "svg.css": src_svg_css,
  "Svg.tsx": src_Svg_tsx,
  "i18n/messages/svg.ts": src_i18n_messages_svg_ts,
  "mechanism-contract.mjs": src_mechanism_contract_mjs,
  "mechanism-diagram.css": src_mechanism_diagram_css,
  "MechanismDiagram.tsx": src_MechanismDiagram_tsx,
  "i18n/messages/mechanismDiagram.ts": src_i18n_messages_mechanismDiagram_ts,
};
// Package shared modules and rewrite their imports inside the trusted SDK's virtual filesystem.
// User component packages retain the existing package-local import boundary.
export const builtinSources: Record<string, string> = Object.fromEntries(
  Object.entries(sources).map(([name, source]) => [
    name,
    source
      .replaceAll('"../../ui/PendingNotice"', '"../ui/PendingNotice"')
      .replaceAll('"../../surface/native-ink.mjs"', '"./native-ink.mjs"')
      .replaceAll(
        '"../../surface/NativeInkPreview"',
        name.startsWith("rich-text/")
          ? '"../NativeInkPreview"'
          : '"./NativeInkPreview"',
      )
      .replaceAll('"../portable/capacity.mjs"', '"./capacity.mjs"')
      // Harness modules (src/datasets) sit beside the blocks in the SDK.
      .replaceAll('"../../datasets/', '"./')
      .replace(
        /(["'])(?:\.\.\/)+lib\//g,
        `$1${"../".repeat(name.split("/").length - 1) || "./"}lib/`,
      )
      .replace(
        /(["'])(?:\.\.\/)+contract\//g,
        `$1${"../".repeat(name.split("/").length - 1) || "./"}contract/`,
      )
      .replaceAll('"../portable/owned-json.mjs"', '"./owned-json.mjs"')
      // Document format modules (src/document) sit in document/ of the SDK.
      .replace(
        /(["'])(?:\.\.\/)+document\//g,
        `$1${"../".repeat(name.split("/").length - 1) || "./"}document/`,
      )
      .replaceAll(
        '"../local-resources"',
        name.includes("/") ? '"../local-resources"' : '"./local-resources"',
      )
      .replaceAll(
        '"../page-references"',
        name.includes("/") ? '"../page-references"' : '"./page-references"',
      )
      .replaceAll(
        '"../title-match"',
        name.includes("/") ? '"../title-match"' : '"./title-match"',
      )
      .replaceAll(
        '"../../portable/mention-contract.mjs"',
        name.startsWith("rich-text/")
          ? '"../mention-contract.mjs"'
          : '"./mention-contract.mjs"',
      )
      .replaceAll(
        '"../../portable/capacity.mjs"',
        name.startsWith("rich-text/")
          ? '"../capacity.mjs"'
          : '"./capacity.mjs"',
      )
      .replaceAll('"../rich-text/', '"./rich-text/')
      .replaceAll('"../page-links"', '"./page-links"')
      .replaceAll('"../custom/selection-bridge"', '"./custom/selection-bridge"')
      .replaceAll(
        '"../custom/useSelectionFrame"',
        '"./custom/useSelectionFrame"',
      )
      .replaceAll(
        '"../../surface/text-selection-model"',
        '"../surface/text-selection-model"',
      )
      .replaceAll(
        '"../../surface/source-runtime"',
        '"../surface/source-runtime"',
      )
      .replaceAll(
        '"../components/rich-text/text-range-edit"',
        '"../rich-text/text-range-edit"',
      )
      .replaceAll(
        '"../../surface/reader-state"',
        name.includes("/")
          ? '"../surface/reader-state"'
          : '"./surface/reader-state"',
      )
      .replaceAll(
        '"../../surface/text-selection"',
        name.includes("/")
          ? '"../surface/text-selection"'
          : '"./surface/text-selection"',
      )
      .replaceAll(
        '"../../editor/',
        name.startsWith("rich-text/") ? '"../editor/' : '"./editor/',
      )
      .replaceAll('"../blocks/', '"../')
      .replaceAll("'../blocks/", "'../")
      .replaceAll(
        '"../../ui/icons"',
        name.startsWith("rich-text/") ? '"../icons"' : '"./icons"',
      )
      .replace(
        /from\s+["']\.\.\/\.\.\/editor\/SelectionToolbar["']/g,
        'from "./SelectionToolbar"',
      )
      .replace(
        /from\s+["']\.\.\/ExpandableSearch["']/g,
        name.includes("/")
          ? 'from "../ExpandableSearch"'
          : 'from "./ExpandableSearch"',
      )
      .replace(/from\s+["'](?:\.\.\/){1,2}ui\/icons["']/g, 'from "./icons"')
      .replace(
        /(from\s+["'])(?:\.\.\/)+i18n(?=["'/])/g,
        `$1${"../".repeat(name.split("/").length - 1) || "./"}i18n`,
      ),
  ]),
);
export const builtinExports: Record<string, string> = {
  ...g2Exports,
  text: "RichText",
  image: "Image",
  table: "Table",
  callout: "Callout",
  toggle: "Toggle",
  stepper: "Stepper",
  divider: "Divider",
  code: "Code",
  "step-walkthrough": "StepWalkthrough",
  "comparison-matrix": "ComparisonMatrix",
  "status-tree": "StatusTree",
  "experiment-tracker": "ExperimentTracker",
  "scene-3d": "Scene3D",
  "event-timeline": "EventTimeline",
  date: "DateMention",
  backlinks: "Backlinks",
  waterfall: "Waterfall",
  roadmap: "Roadmap",
  "card-grid": "CardGrid",
  "structure-browser": "StructureBrowser",
  "command-reference": "CommandReference",
  "step-guide": "StepGuide",
  "layer-diagram": "LayerDiagram",
  "sequence-diagram": "SequenceDiagram",
  chart: "Chart",
  mindmap: "Mindmap",
  flowchart: "Flowchart",
  "multi-level-view": "MultiLevelView",
  "mechanism-diagram": "MechanismDiagram",
  svg: "Svg",
  archify: "Archify",
  "diagram-design": "DiagramDesign",
  "fireworks-tech-graph": "FireworksTechGraph",
  database: "Database",
  metrics: "Metrics",
  playground: "Playground",
  gallery: "Gallery",
  bookmark: "Bookmark",
  video: "Video",
  audio: "Audio",
  pdf: "PDF",
  references: "References",
};
