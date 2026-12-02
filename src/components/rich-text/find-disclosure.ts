import { useSyncExternalStore, type RefObject } from "react";

// A find result can temporarily disclose its ancestors without changing the document
// or the reader's saved choice of section or step.
let target: Element | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function setFindTarget(next: Element | null, reveal = true) {
  if (next === target || (!reveal && !target)) return;
  target = next;
  for (const notify of listeners) notify();
}

export function useFindTarget(ref: RefObject<HTMLElement | null>) {
  return useSyncExternalStore(
    subscribe,
    () => (ref.current?.contains(target) ? target : null),
    () => null,
  );
}

export function useFindStep(ref: RefObject<HTMLElement | null>, steps: string) {
  const found = useFindTarget(ref);
  return found && ref.current
    ? Array.from(ref.current.querySelectorAll(steps)).findIndex((step) =>
        step.contains(found),
      )
    : -1;
}
