import { useEffect, useState } from "react";
import type { SampleState } from "../core/onboarding";
import type { PageSummary } from "../core/model";
import type { AgentConnectionRecord } from "../agent/mcp-connections";
import { getLocale, resolveLocale, translator, type Locale } from "../i18n";
import messages from "../i18n/messages/onboarding";
import { desktop, errorCode, errorMessage } from "../host/bridge";

export const SAMPLE_KEYS = ["kyoto", "attention", "foldable"] as const;
export type SampleKey = (typeof SAMPLE_KEYS)[number];
export function visibleSamplePages(
  samples: SampleState | null,
  pages?: PageSummary[],
) {
  if (samples?.state !== "seeded" || !pages) return [];
  return SAMPLE_KEYS.flatMap((key) => {
    const page = pages.find(
      (item) => item.id === samples.pages[key] && !item.archived,
    );
    return page ? [{ key, page }] : [];
  });
}

const sources: Record<
  Locale,
  Record<SampleKey, () => Promise<{ default: string }>>
> = {
  "zh-CN": {
    kyoto: () => import("../../resources/samples/zh-CN/kyoto.showai.json?raw"),
    attention: () =>
      import("../../resources/samples/zh-CN/attention.showai.json?raw"),
    foldable: () =>
      import("../../resources/samples/zh-CN/foldable.showai.json?raw"),
  },
  en: {
    kyoto: () => import("../../resources/samples/en/kyoto.showai.json?raw"),
    attention: () =>
      import("../../resources/samples/en/attention.showai.json?raw"),
    foldable: () =>
      import("../../resources/samples/en/foldable.showai.json?raw"),
  },
};

export interface Onboarding {
  samples: SampleState | null;
  connections: AgentConnectionRecord[];
}

export function useSampleProject(
  home: string | null,
  onCreated: () => Promise<unknown>,
  onError: (error: unknown) => void,
) {
  const [samples, setSamples] = useState<SampleState | null>(null);
  const [progress, setProgress] = useState<{
    home: string;
    phase: "seeding" | "ready";
  } | null>(null);
  useEffect(() => {
    setSamples(null);
    setProgress(null);
    if (!home) return;
    let stopped = false;
    void (async () => {
      const current = await desktop
        .invoke<Onboarding>("agent:onboarding")
        .catch((reason) => {
          if (errorCode(reason) === "UNAVAILABLE") return null;
          throw reason;
        });
      if (stopped || !current) return;
      setSamples(current.samples);
      if (!current.samples || current.samples.state === "seeded") return;
      setProgress({ home, phase: "seeding" });
      const locale =
        current.samples.state === "seeding" && current.samples.locale
          ? resolveLocale(current.samples.locale)
          : getLocale();
      const t = translator(messages);
      const pages = await Promise.all(
        SAMPLE_KEYS.map(async (key) => ({
          key,
          artifact: (await sources[locale][key]()).default,
        })),
      );
      if (stopped) return;
      const next = await desktop.invoke<SampleState | null>(
        "agent:seedSamples",
        {
          name: messages.catalogs[locale]["samples.project"],
          icon: "🧩",
          locale,
          pages,
        },
      );
      if (stopped) return;
      setSamples(next);
      if (next?.state === "seeded") await onCreated();
      if (next?.state === "failed")
        onError(new Error(t("samples.failed", { error: next.error })));
    })()
      .catch((reason) => {
        if (!stopped) onError(new Error(errorMessage(reason)));
      })
      .finally(() => {
        if (!stopped) setProgress({ home, phase: "ready" });
      });
    return () => {
      stopped = true;
    };
  }, [home]);
  return {
    samples,
    preparing: progress?.home === home && progress.phase === "seeding",
    ready: !home || (progress?.home === home && progress.phase === "ready"),
  };
}
