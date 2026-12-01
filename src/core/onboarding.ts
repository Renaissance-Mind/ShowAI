import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicLibraryFile } from "./library-files";
import { withLibraryLock } from "./library-lock";

export type SampleState =
  | { state: "pending"; markedAt: string }
  | { state: "seeding"; startedAt: string; locale?: string }
  | {
      state: "seeded";
      projectId: string;
      locale: string;
      pages: Record<string, string>;
      seededAt: string;
    }
  | { state: "failed"; error: string; failedAt: string };

export interface OnboardingState {
  format: "showai-onboarding";
  version: 1;
  samples: SampleState;
}

export const onboardingPath = (root: string) =>
  join(root, "local", "onboarding.json");

export async function readOnboarding(
  root: string,
): Promise<OnboardingState | null> {
  const text = await readFile(onboardingPath(root), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (text === null) return null;
  const value = JSON.parse(text) as OnboardingState;
  if (
    value.format !== "showai-onboarding" ||
    value.version !== 1 ||
    !value.samples ||
    !["pending", "seeding", "seeded", "failed"].includes(value.samples.state)
  )
    throw new Error("Invalid library onboarding state.");
  return value;
}

export async function writeOnboarding(root: string, samples: SampleState) {
  const value: OnboardingState = {
    format: "showai-onboarding",
    version: 1,
    samples,
  };
  await atomicLibraryFile(
    root,
    onboardingPath(root),
    Buffer.from(JSON.stringify(value, null, 2) + "\n"),
  );
}

export async function markNewLibrary(root: string) {
  await withLibraryLock(root, async () => {
    if (!(await readOnboarding(root)))
      await writeOnboarding(root, {
        state: "pending",
        markedAt: new Date().toISOString(),
      });
  });
}
