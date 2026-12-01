import {
  useContext,
  useDeferredValue,
  useMemo,
  lazy,
  Suspense,
} from "react";
import type { JSONContent } from "@tiptap/core";
import type { BlockProps } from "../blocks/types";
import type { RichTextEditorProps } from "./RichTextEditor";
import { loadRichTextEditor } from "./load-editor";
import { PendingNotice } from "../../ui/PendingNotice";
import { RichTextNode } from "./RichTextView";
import { RichTextEnvironment } from "./environment";
import { useTranslator } from "../../i18n/react";
import messages from "../../i18n/messages/richText";
import {
  richTextDocument,
  validateRichTextData,
  richTextStyle,
} from "../../document/rich-text.mjs";
import "../blocks/katex.css";
import { installNoteBubbles } from "../blocks/note-bubble";

const RichTextEditor = /* @__PURE__ */ lazy(loadRichTextEditor);

export type RichTextHost = Pick<
  RichTextEditorProps,
  | "additionalExtensions"
  | "onEditorReady"
  | "onInsertNative"
  | "onDetachBlock"
  | "emitInitialUpdate"
  | "retentionKey"
> & {
  continuousPage?: boolean;
  onContentChange?: (
    content: JSONContent,
    options?: { separateHistory?: boolean; historyGroup?: string },
  ) => void;
};
export function RichText({
  data,
  onChange,
  readOnly,
  host,
}: BlockProps & { host?: RichTextHost }) {
  const t = useTranslator(messages);
  installNoteBubbles();
  validateRichTextData(data);
  const editable = !readOnly && !!(onChange || host?.onContentChange);
  const editorReady = useDeferredValue(editable, editable && !host?.continuousPage);
  const content = useMemo(
    () =>
      editable && typeof data.content == "object"
        ? (data.content as JSONContent)
        : richTextDocument(data),
    [data.content, data.format, editable],
  );
  const { renderWidget } = useContext(RichTextEnvironment);
  const style = richTextStyle(data);
  const pending = <PendingNotice label={t("opening")} minHeight={120} lines={3} />;
  return (
    <section
      className="sb-primitive sb-text rich-text-component"
      data-component-kind="text"
      aria-label={t("region")}
      style={style}
    >
      {editable ? (
        <Suspense fallback={pending}>
          {editorReady ? (
            <RichTextEditor
              {...host}
              trailingNode={!host?.continuousPage}
              content={content}
              readOnly={false}
              onChange={(next, options) => {
                if (host?.onContentChange) host.onContentChange(next, options);
                else onChange?.({ ...data, content: next, format: "richtext" });
              }}
            />
          ) : pending}
        </Suspense>
      ) : (
        <div className="sb-rich-text portable-content">
          <RichTextNode
            node={content}
            renderWidget={(kind, data, inline) =>
              renderWidget({ kind, data, readOnly: true, inline })
            }
          />
        </div>
      )}
    </section>
  );
}
