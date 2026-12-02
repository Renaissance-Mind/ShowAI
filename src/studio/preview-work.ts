import { onInputActivity } from "../ui/input-activity";

export class PreviewQueue {
  private pending: (() => void)[] = [];
  private running = false;
  private paused = false;
  private scheduled = false;

  constructor(
    private schedule: (run: () => void) => void = (run) => setTimeout(run, 0),
  ) {}

  pause(paused: boolean) {
    this.paused = paused;
    this.pump();
  }

  enqueue<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const aborted = () => {
        const index = this.pending.indexOf(start);
        if (index >= 0) this.pending.splice(index, 1);
        reject(signal.reason);
      };
      const start = () => {
        signal.removeEventListener("abort", aborted);
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        this.running = true;
        void Promise.resolve()
          .then(run)
          .then(resolve, reject)
          .finally(() => {
            this.running = false;
            this.pump();
          });
      };
      if (signal.aborted) return reject(signal.reason);
      signal.addEventListener("abort", aborted, { once: true });
      this.pending.push(start);
      this.pump();
    });
  }

  private pump() {
    if (this.running || this.paused || this.scheduled || !this.pending.length)
      return;
    this.scheduled = true;
    this.schedule(() => {
      this.scheduled = false;
      if (this.running || this.paused) return;
      this.pending.shift()?.();
      this.pump();
    });
  }
}

let queue: PreviewQueue | undefined;
function previewQueue() {
  if (!queue) {
    const nextQueue = new PreviewQueue((run) =>
      window.requestIdleCallback(run, { timeout: 1000 }),
    );
    queue = nextQueue;
    onInputActivity((paused) => nextQueue.pause(paused));
  }
  return queue;
}

let desktopActivityRegistered = false;
export function trackDesktopPreviewActivity() {
  if (!window.showai?.pageThumbnails || desktopActivityRegistered) return;
  desktopActivityRegistered = true;
  onInputActivity((paused) => {
    void window
      .showai!.invoke("pages:thumbnailActivity", { paused })
      .catch((reason) =>
        console.warn("Couldn't update preview input priority", reason),
      );
  });
}

export function previewWork<T>(run: () => Promise<T>, signal: AbortSignal) {
  return previewQueue().enqueue(run, signal);
}
