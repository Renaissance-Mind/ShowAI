import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { onPreviewActivity } from "../../studio/preview-work";
import { useReaderStateScope } from "../../surface/reader-state";

const VISIBLE_BATCH = 3;
const VIEW_MARGIN = 200;
const HEIGHT_SLOT = "layout.height";

function nearInitialView(element: HTMLElement) {
  const box = element.getBoundingClientRect();
  return (
    (box.width > 0 || box.height > 0) &&
    box.right >= -VIEW_MARGIN &&
    box.left <= window.innerWidth + VIEW_MARGIN &&
    box.bottom >= -VIEW_MARGIN &&
    box.top <= window.innerHeight + VIEW_MARGIN
  );
}

function scheduleIdleMount(run: () => void) {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 1000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 50);
  return () => window.clearTimeout(id);
}

export class MountQueue {
  private waiting = new Map<Element, () => void>();
  private rendering = new Map<Element, () => void>();
  private added = new Set<HTMLElement>();
  private visible = new Set<Element>();
  private observer?: IntersectionObserver;
  private unsubscribeActivity?: () => void;
  private interacting = false;
  private cancelIdle?: () => void;

  request(element: HTMLElement, mount: () => void) {
    this.waiting.set(element, mount);
    if (!this.added.size) queueMicrotask(this.measureNew);
    this.added.add(element);
    return () => {
      this.waiting.delete(element);
      this.rendering.delete(element);
      this.added.delete(element);
      this.visible.delete(element);
      this.observer?.unobserve(element);
      if (!this.waiting.size && !this.rendering.size) this.dispose();
      else this.schedule();
    };
  }

  private measureNew = () => {
    // The scroll container restores its position in a parent layout effect.
    const mounts: (() => void)[] = [];
    for (const element of this.added) {
      if (nearInitialView(element)) mounts.push(this.take(element));
      else this.observe(element);
    }
    this.added.clear();
    if (mounts.length) flushSync(() => mounts.forEach((mount) => mount()));
    this.schedule();
  };

  private observe(element: HTMLElement) {
    if (!this.observer) {
      this.observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting && this.waiting.has(target))
            this.visible.add(target);
          else this.visible.delete(target);
        }
        this.schedule();
      });
      this.unsubscribeActivity = onPreviewActivity((active) => {
        this.interacting = active;
        this.schedule();
      });
    }
    this.observer.observe(element);
  }

  flush() {
    // Committing a parent can register more placeholders in its layout effects.
    while (this.waiting.size || this.rendering.size) {
      const mounts = [...this.rendering.values(), ...this.waiting.values()];
      this.dispose();
      flushSync(() => mounts.forEach((mount) => mount()));
    }
  }

  dispose() {
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    this.unsubscribeActivity?.();
    this.unsubscribeActivity = undefined;
    this.observer?.disconnect();
    this.observer = undefined;
    this.added.clear();
    this.visible.clear();
    this.waiting.clear();
    this.rendering.clear();
  }

  private schedule() {
    if (
      this.waiting.size &&
      !this.interacting &&
      !this.visible.size &&
      !this.rendering.size
    ) {
      this.cancelIdle ??= scheduleIdleMount(() => {
        this.cancelIdle = undefined;
        this.mountBatch(this.waiting.keys(), 1);
      });
      return;
    }
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    if (this.visible.size && this.rendering.size < VISIBLE_BATCH)
      this.mountBatch(this.visible, VISIBLE_BATCH);
  }

  private mountBatch(elements: Iterable<Element>, limit: number) {
    const mounts: (() => void)[] = [];
    for (const element of elements) {
      if (this.rendering.size >= limit) break;
      mounts.push(this.take(element));
    }
    startTransition(() => mounts.forEach((mount) => mount()));
  }

  private take(element: Element) {
    const mount = this.waiting.get(element)!;
    this.waiting.delete(element);
    this.visible.delete(element);
    this.rendering.set(element, mount);
    return mount;
  }
}

export const MountQueueContext = createContext<MountQueue | null>(null);

export function useQueuedMount() {
  const queue = useContext(MountQueueContext);
  const reader = useReaderStateScope();
  const [mounted, setMounted] = useState(!queue);
  const placeholder = useRef<HTMLDivElement>(null);
  const measured = useRef<{
    parent: HTMLElement;
    chrome: number;
    baseline: number;
    anchored: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const element = placeholder.current;
    if (mounted || !queue || !element) return;
    const parent = element.parentElement;
    if (parent) {
      const baseline = parent.offsetHeight;
      measured.current = {
        parent,
        baseline,
        chrome: baseline - element.offsetHeight,
        anchored: false,
      };
    }
    return queue.request(element, () => setMounted(true));
  }, [mounted, queue]);
  useLayoutEffect(() => {
    const target = measured.current;
    if (!mounted || !target || target.anchored) return;
    target.anchored = true;
    if (!target.parent.isConnected) return;
    const scroller = target.parent.closest<HTMLElement>(".container-page");
    if (!scroller || scroller.dataset.restoringScroll) return;
    const height = target.parent.offsetHeight;
    const box = target.parent.getBoundingClientRect();
    if (
      height &&
      box.top + (box.height * target.baseline) / height <=
        scroller.getBoundingClientRect().top
    )
      scroller.scrollTop += height - target.baseline;
  }, [mounted]);
  useEffect(() => {
    const target = measured.current;
    if (!mounted || !target || !reader?.block) return;
    const { store, page, block } = reader;
    const observer = new ResizeObserver(([entry]) => {
      const outerHeight =
        entry.borderBoxSize?.[0]?.blockSize ?? target.parent.offsetHeight;
      const height = outerHeight - target.chrome;
      if (outerHeight && height > 0)
        store.write(page, block, HEIGHT_SLOT, Math.round(height));
    });
    observer.observe(target.parent);
    return () => observer.disconnect();
  }, [mounted, reader]);
  const saved = reader?.block
    ? reader.store.read(reader.page, reader.block, HEIGHT_SLOT)
    : undefined;
  return {
    mounted,
    placeholder,
    height: typeof saved === "number" && saved > 0 ? saved : undefined,
  };
}
