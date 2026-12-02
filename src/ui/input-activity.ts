let observing = false;
let inputPaused = false;
const activityListeners = new Set<(paused: boolean) => void>();

function observeInputActivity() {
  if (observing) return;
  observing = true;
  const pointers = new Set<number>();
  let idle: ReturnType<typeof setTimeout>;
  const pause = (value: boolean) => {
    if (inputPaused === value) return;
    inputPaused = value;
    for (const listener of activityListeners) listener(value);
  };
  const defer = () => {
    pause(true);
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (!pointers.size) pause(false);
    }, 160);
  };
  window.addEventListener(
    "pointerdown",
    (event) => {
      pointers.add(event.pointerId);
      defer();
    },
    true,
  );
  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const)
    window.addEventListener(
      type,
      (event) => {
        pointers.delete(event.pointerId);
        defer();
      },
      true,
    );
  for (const type of ["wheel", "scroll"])
    window.addEventListener(type, defer, { capture: true, passive: true });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") pointers.clear();
      defer();
    },
    true,
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      if (!event.buttons && pointers.size) {
        pointers.clear();
        defer();
      }
    },
    true,
  );
  window.addEventListener("blur", () => {
    pointers.clear();
    defer();
  });
  defer();
}

export function onInputActivity(listener: (paused: boolean) => void) {
  observeInputActivity();
  activityListeners.add(listener);
  listener(inputPaused);
  return () => {
    activityListeners.delete(listener);
  };
}
