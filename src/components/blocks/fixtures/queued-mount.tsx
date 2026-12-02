import {
  Activity,
  StrictMode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { MountQueue, MountQueueContext, useQueuedMount } from "../mount-queue";
import { Widget } from "../Widget";
import "../../../surface/containers.css";
import {
  ReaderStateContext,
  ReaderStateStore,
} from "../../../surface/reader-state";

const store = new ReaderStateStore(localStorage);
const report = {
  anchor: 0,
  expected: [] as string[],
  firstFrame: [] as string[],
  print: undefined as
    { pendingBefore: boolean; nestedAfter: boolean } | undefined,
};
declare global {
  interface Window {
    queuedMountReport: typeof report;
  }
}
window.queuedMountReport = report;
const parameters = new URLSearchParams(location.search);
const longPage = parameters.has("scroll");

function NestedComponent() {
  const queued = useQueuedMount();
  return (
    <section style={{ padding: 7 }}>
      {queued.mounted ? (
        <div data-mounted="nested" style={{ height: 80 }} />
      ) : (
        <div ref={queued.placeholder} style={{ height: queued.height ?? 30 }} />
      )}
    </section>
  );
}

function Component({ id }: { id: number }) {
  const queued = useQueuedMount();
  const [clicked, setClicked] = useState(false);
  return (
    <section
      data-component={id}
      style={{
        padding: "10px 0",
        borderTop: "2px solid transparent",
        borderBottom: "4px solid transparent",
        boxSizing: "border-box",
      }}
    >
      <div data-anchor={id} />
      {queued.mounted ? (
        <div data-mounted={id} style={{ height: 400 }}>
          <button onClick={() => setClicked(true)}>
            {clicked ? "Kept" : `Component ${id}`}
          </button>
          {id === 6 && (
            <ReaderStateContext.Provider
              value={{ store, page: "queued-page", block: "nested" }}
            >
              <NestedComponent />
            </ReaderStateContext.Provider>
          )}
        </div>
      ) : (
        <div
          ref={queued.placeholder}
          data-placeholder={id}
          style={{ height: queued.height ?? 180 }}
        />
      )}
    </section>
  );
}

function Content() {
  useLayoutEffect(() => {
    if (longPage) return;
    const scroller = document.querySelector<HTMLElement>(".container-page")!;
    if (scroller.querySelectorAll("[data-mounted]").length === 9) return;
    scroller.scrollTop = 1236;
    report.anchor = document
      .querySelector('[data-anchor="6"]')!
      .getBoundingClientRect().top;
    report.expected = [
      ...scroller.querySelectorAll<HTMLElement>("[data-placeholder]"),
    ]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.bottom >= -200 && rect.top <= innerHeight + 200;
      })
      .map((element) => element.dataset.placeholder!);
    const frame = requestAnimationFrame(() => {
      report.firstFrame = [
        ...scroller.querySelectorAll<HTMLElement>("[data-mounted]"),
      ].map((element) => element.dataset.mounted!);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      className="container-page"
      style={{
        height: 300,
        overflow: "auto",
        overflowAnchor: "none",
        transform: `scale(${parameters.get("scale") ?? 1})`,
        transformOrigin: "top left",
      }}
    >
      {Array.from({ length: longPage ? 48 : 8 }, (_, id) => (
        <ReaderStateContext.Provider
          key={id}
          value={{ store, page: "queued-page", block: `component-${id}` }}
        >
          <Component id={id} />
        </ReaderStateContext.Provider>
      ))}
      {longPage && (
        <ReaderStateContext.Provider
          value={{ store, page: "queued-page", block: "chart" }}
        >
          <section data-chart="">
            <Widget
              kind="chart"
              readOnly
              data={{
                title: "Queued chart",
                type: "bar",
                labels: ["A", "B"],
                series: [{ name: "Series", values: [1, 2] }],
                height: 350,
              }}
            />
          </section>
        </ReaderStateContext.Provider>
      )}
    </div>
  );
}

function PrintDuringMount({ queue }: { queue: MountQueue }) {
  const [mounted, setMounted] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = placeholder.current;
    if (!element) return;
    let printing = false;
    return queue.request(element, () => {
      setMounted(true);
      if (printing) return;
      printing = true;
      queueMicrotask(() => {
        const pendingBefore = element.isConnected;
        window.dispatchEvent(new Event("beforeprint"));
        report.print = {
          pendingBefore,
          nestedAfter: !!document.querySelector('[data-mounted="nested"]'),
        };
      });
    });
  }, [mounted, queue]);
  return (
    <section style={{ marginTop: "200vh" }}>
      {mounted ? <NestedComponent /> : <div ref={placeholder} />}
    </section>
  );
}

function Fixture() {
  const [queue] = useState(() => new MountQueue());
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const print = () => queue.flush();
    window.addEventListener("beforeprint", print);
    return () => window.removeEventListener("beforeprint", print);
  }, [queue]);
  return (
    <>
      <button onClick={() => setVisible(!visible)}>Toggle page</button>
      <MountQueueContext.Provider value={queue}>
        <Activity mode={visible ? "visible" : "hidden"}>
          {parameters.has("print") ? (
            <PrintDuringMount queue={queue} />
          ) : (
            <Content />
          )}
        </Activity>
      </MountQueueContext.Provider>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Fixture />
  </StrictMode>,
);
