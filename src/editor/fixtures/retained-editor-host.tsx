import { Activity, StrictMode, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { RetainedEditorContent } from "../../components/rich-text/RetainedEditorContent";
import { createExtensions } from "../../components/rich-text/extensions";
import "../../components/rich-text/editor.css";
import {
  readerStateStore,
  ReaderStateContext,
} from "../../surface/reader-state";
import {
  WorkspaceEditors,
  WorkspaceEditorContext,
  useWorkspaceEditor,
} from "../workspace-editor";

function Probe() {
  const [count, setCount] = useState(0);
  return (
    <NodeViewWrapper>
      <button onClick={() => setCount(count + 1)}>
        Node view count {count}
      </button>
      <iframe
        title="Retained frame"
        srcDoc={'<input aria-label="Frame draft" value="original">'}
      />
    </NodeViewWrapper>
  );
}
const ProbeNode = Node.create({
  name: "hostProbe",
  group: "block",
  atom: true,
  selectable: false,
  renderHTML: () => ["section"],
  addNodeView: () => ReactNodeViewRenderer(Probe),
});
const extensions = [...createExtensions(), ProbeNode];
const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
function Content({
  scope,
  host,
  onPublication,
  onInteraction,
}: {
  scope: string;
  host: string;
  onPublication: (host: string) => void;
  onInteraction: (interaction: string) => void;
}) {
  const editor = useWorkspaceEditor({
    retentionKey: "same-page",
    extensions,
    onUpdate: () => onPublication(host),
    editorProps: {
      handleKeyDown: (_view, event) => {
        if (event.key === "F8") onInteraction(`key:${host}`);
        return false;
      },
      handleClick: () => {
        onInteraction(`click:${host}`);
        return false;
      },
    },
    content: {
      type: "doc",
      content: [
        paragraph(`Saved ${scope} Page content`),
        { type: "hostProbe" },
        {
          type: "toggle",
          attrs: { id: "fold", title: "Details", open: true },
          content: [paragraph("Toggle text")],
        },
        {
          type: "callout",
          attrs: { id: "notice", title: "Notice" },
          content: [
            paragraph("Callout text"),
            {
              type: "stepper",
              attrs: { id: "steps" },
              content: [
                {
                  type: "step",
                  attrs: { title: "First" },
                  content: [paragraph("First body")],
                },
                {
                  type: "step",
                  attrs: { title: "Second" },
                  content: [paragraph("Second body")],
                },
              ],
            },
          ],
        },
      ],
    },
  });
  const initialSlots = useRef<
    { node: globalThis.Node; parent: ParentNode | null }[]
  >([]);
  useLayoutEffect(() => {
    if (!editor) return;
    initialSlots.current = [];
    editor.state.doc.descendants((node, pos) => {
      if (["toggle", "callout", "stepper"].includes(node.type.name)) {
        const slot = editor.view.domAtPos(pos + 1).node;
        initialSlots.current.push({ node: slot, parent: slot.parentNode });
      }
    });
  }, [editor]);
  const [report, setReport] = useState("");
  return (
    <>
      <RetainedEditorContent data-editor-scope={scope} editor={editor} />
      <button
        onClick={() =>
          setReport(
            JSON.stringify({
              selection: editor?.state.selection.toJSON(),
              text: editor?.state.doc.textContent,
              destroyed: editor?.isDestroyed,
              stableSlots: initialSlots.current.filter(
                ({ node, parent }) =>
                  node.isConnected && node.parentNode === parent,
              ).length,
            }),
          )
        }
      >
        Inspect Editor {scope}
      </button>
      <output data-editor-report>{report}</output>
    </>
  );
}
function Scope({ name }: { name: string }) {
  const [host, setHost] = useState("embedded"),
    [visible, setVisible] = useState(true),
    [publicationHost, setPublicationHost] = useState(""),
    [interaction, setInteraction] = useState(""),
    [editors] = useState(() => new WorkspaceEditors());
  return (
    <section data-scope={name}>
      <WorkspaceEditorContext.Provider value={editors}>
        <button
          onClick={() => setHost(host === "embedded" ? "expanded" : "embedded")}
        >
          Switch Page host {name}
        </button>
        <button onClick={() => setVisible(!visible)}>
          Toggle Activity {name}
        </button>
        <output data-publication-host>{publicationHost}</output>
        <output data-interaction-host>{interaction}</output>
        <Activity mode={visible ? "visible" : "hidden"}>
          <section key={host} data-host={host}>
            <h1>
              {name} {host}
            </h1>
            <Content
              scope={name}
              host={host}
              onPublication={setPublicationHost}
              onInteraction={setInteraction}
            />
          </section>
        </Activity>
      </WorkspaceEditorContext.Provider>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ReaderStateContext.Provider
      value={{ page: "retained-page", store: readerStateStore() }}
    >
      <Scope name="A" />
      <Scope name="B" />
    </ReaderStateContext.Provider>
  </StrictMode>,
);
