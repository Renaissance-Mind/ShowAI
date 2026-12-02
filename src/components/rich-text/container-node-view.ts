import {
  NodeView,
  type NodeViewProps,
  type NodeViewRenderer,
  type NodeViewRendererProps,
} from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import type { FunctionComponent } from "react";
import { richTextStyle } from "../../document/rich-text.mjs";

export type ContainerControlsProps = Pick<
  NodeViewProps,
  "editor" | "node" | "getPos" | "updateAttributes"
> & { wrapper: HTMLElement; body: HTMLElement };

type Controls = FunctionComponent<ContainerControlsProps>;
type ContainerKind = "callout" | "toggle" | "stepper";

class ContainerNodeView extends NodeView<Controls> {
  private readonly root: HTMLElement;
  private readonly wrapper: HTMLElement;
  private readonly content: HTMLElement;
  private readonly title?: HTMLElement;
  private readonly controls: ReactRenderer<unknown, ContainerControlsProps>;

  constructor(
    kind: ContainerKind,
    Controls: Controls,
    props: NodeViewRendererProps,
  ) {
    super(Controls, props);
    const doc = props.view.dom.ownerDocument;
    this.root = doc.createElement("div");
    this.root.className = `react-renderer node-${kind}`;
    this.wrapper = doc.createElement("div");
    this.wrapper.className = `document-${kind}`;
    this.wrapper.dataset.nodeViewWrapper = "";
    this.wrapper.style.whiteSpace = "normal";
    this.root.append(this.wrapper);

    const body = doc.createElement("div");
    const slot = kind === "toggle" ? doc.createElement("div") : body;
    slot.dataset.nodeViewContent = "";
    slot.style.whiteSpace = "pre-wrap";
    this.content = doc.createElement("div");
    this.content.dataset.nodeViewContentReact = "";
    this.content.dataset.nodeViewWrapper = "";
    this.content.style.whiteSpace = "inherit";
    slot.append(this.content);

    let controlsClass = "";
    if (kind === "callout") {
      controlsClass = "callout-decoration";
      body.className = "callout-content";
      this.title = doc.createElement("strong");
      this.title.contentEditable = "false";
      const column = doc.createElement("div");
      column.append(this.title, body);
      this.wrapper.append(column);
    } else if (kind === "toggle") {
      controlsClass = "toggle-heading";
      body.className = "toggle-body";
      body.hidden = !this.node.attrs.open;
      body.append(slot);
      this.wrapper.append(body);
    } else {
      body.className = "stepper-steps";
      body.dataset.active = "0";
      this.wrapper.append(body);
    }
    this.syncAttributes();

    this.controls = new ReactRenderer(Controls, {
      editor: this.editor,
      props: {
        editor: this.editor,
        node: this.node,
        getPos: this.getPos,
        updateAttributes: this.updateAttributes.bind(this),
        wrapper: this.wrapper,
        body,
      } satisfies ContainerControlsProps,
    });
    this.controls.element.contentEditable = "false";
    this.controls.element.className = controlsClass;
    this.wrapper.prepend(this.controls.element);
  }

  get dom() {
    return this.root;
  }
  get contentDOM() {
    return this.content;
  }

  private syncAttributes(previous?: NodeViewProps["node"]) {
    const { attrs } = this.node;
    if (attrs.id !== previous?.attrs.id) {
      if (attrs.id == null) delete this.wrapper.dataset.blockId;
      else this.wrapper.dataset.blockId = attrs.id;
    }
    if (attrs.componentStyle !== (previous?.attrs.componentStyle ?? null)) {
      for (const [key, value] of Object.entries(
        richTextStyle(attrs.componentStyle),
      )) {
        const property = key.replace(
          /[A-Z]/g,
          (letter) => `-${letter.toLowerCase()}`,
        );
        this.wrapper.style.setProperty(
          property,
          typeof value === "number" ? `${value}px` : (value ?? ""),
        );
      }
    }
    if (this.title) {
      if (attrs.tone !== previous?.attrs.tone)
        this.wrapper.className = `document-callout tone-${attrs.tone}`;
      if (attrs.title !== previous?.attrs.title) {
        this.title.textContent = attrs.title;
        this.title.hidden = !attrs.title;
      }
    }
  }

  update(node: NodeViewProps["node"]) {
    if (node.type !== this.node.type) return false;
    const previous = this.node;
    this.node = node;
    if (node.attrs !== previous.attrs) this.syncAttributes(previous);
    this.controls.updateProps({ node });
    return true;
  }

  destroy() {
    this.controls.destroy();
  }
}

export function containerNodeView(
  kind: ContainerKind,
  Controls: Controls,
): NodeViewRenderer {
  return (props) => {
    // EditorContent installs the live node views once its shared portal host exists.
    if (!("contentComponent" in props.editor && props.editor.contentComponent))
      return { dom: props.view.dom.ownerDocument.createElement("span") };
    return new ContainerNodeView(kind, Controls, props);
  };
}
