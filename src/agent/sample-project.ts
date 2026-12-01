import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { withChangeContext } from "../core/history-context";
import type { HistoryEntry } from "../core/history-model";
import { readLibraryBytes, safeLibraryPath } from "../core/library-files";
import { withLibraryLock } from "../core/library-lock";
import {
  mutateLibrary,
  versionedLibrary,
  writeLibraryFiles,
} from "../core/library-runtime";
import {
  readOnboarding,
  writeOnboarding,
  type SampleState,
} from "../core/onboarding";
import { parseArtifact } from "../portable/validation.mjs";
import { AgentService } from "./service";

const sampleInput = z.object({
  name: z.string(),
  icon: z.string().optional(),
  locale: z.string(),
  pages: z
    .array(z.object({ key: z.string().min(1), artifact: z.string() }))
    .min(1)
    .max(10)
    .refine(
      (pages) => new Set(pages.map((page) => page.key)).size === pages.length,
      "Sample keys must be unique.",
    ),
});
const seedMessage = "Create sample project";
const sampleReceipt = "imports/sample-project.json";
const seededSamples = z.object({
  state: z.literal("seeded"),
  projectId: z.string(),
  pages: z.record(z.string(), z.string()),
  locale: z.string(),
  seededAt: z.string(),
}) satisfies z.ZodType<Extract<SampleState, { state: "seeded" }>>;

async function* previousChanges(root: string): AsyncGenerator<HistoryEntry> {
  const library = versionedLibrary(root);
  const head = await library?.head();
  if (library && head) yield await library.entryAt(head);
  const directory = await safeLibraryPath(
    root,
    join(root, "local", "receipts"),
  );
  const names = await readdir(directory).catch(
    (reason: NodeJS.ErrnoException) => {
      if (reason.code === "ENOENT") return [];
      throw reason;
    },
  );
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const bytes = await readLibraryBytes(root, join(directory, name));
    if (bytes) yield JSON.parse(bytes.toString());
  }
}

// Older libraries recorded the generated IDs only in the system transaction.
async function legacySeed(root: string, keys: string[]) {
  for await (const entry of previousChanges(root)) {
    if (
      entry.actor.kind !== "system" ||
      entry.channel !== "system" ||
      entry.message !== seedMessage
    )
      continue;
    const project = entry.resources.find((item) => item.kind === "project");
    if (!project) continue;
    // The original workbench committed these keys in this order, including pages later purged.
    const bundled = ["foldable", "attention", "kyoto"];
    const creationOrder =
      bundled.length === keys.length &&
      bundled.every((key) => keys.includes(key))
        ? bundled
        : [...keys].reverse();
    const pages = entry.resources.filter(
      (item) => item.kind === "page" && item.projectId === project.id,
    );
    if (pages.length > keys.length)
      throw new Error(
        "The original seed contains more pages than the supplied samples.",
      );
    return {
      projectId: project.id,
      pages: new Map(
        pages.map((page, index) => [creationOrder[index], page.id]),
      ),
    };
  }
}

export async function seedSampleProject(
  home: string,
  raw: unknown,
): Promise<SampleState | null> {
  const root = resolve(home);
  const initial = (await readOnboarding(root))?.samples;
  if (!initial || initial.state === "seeded") return initial ?? null;
  return withLibraryLock(root, async () => {
    const state = (await readOnboarding(root))?.samples;
    if (!state || state.state === "seeded") return state ?? null;
    const library = versionedLibrary(root);
    const interrupted = state.state !== "pending";
    if (library) {
      await library.recover();
      if ((await library.treeEntries({ paths: [sampleReceipt] })).length) {
        const receipt = await library.readFile(sampleReceipt);
        const seeded = seededSamples.parse(JSON.parse(receipt.toString()));
        await writeOnboarding(root, seeded);
        return seeded;
      }
    }
    const input = sampleInput.parse(raw);
    const artifacts = input.pages.map((page) => ({
      key: page.key,
      ...parseArtifact(page.artifact),
    }));
    const legacy = interrupted
      ? await legacySeed(
          root,
          artifacts.map((page) => page.key),
        )
      : undefined;
    await writeOnboarding(root, {
      state: "seeding",
      startedAt:
        state.state === "seeding" ? state.startedAt : new Date().toISOString(),
      locale: input.locale,
    });
    const service = new AgentService({ root });
    const context = {
      actor: { kind: "system" },
      channel: "system",
      operationId: randomUUID(),
      message: seedMessage,
    } as const;
    try {
      const seeded = await withChangeContext(context, () =>
        mutateLibrary(
          root,
          async () => {
            const projectId =
              legacy?.projectId ??
              (await service.createProject(input.name, undefined, input.icon))
                .id;
            const active =
              !legacy ||
              (await service.store.listProjects({ projectIds: [projectId] }))
                .length > 0;
            const pages = new Map(legacy?.pages);
            if (active) {
              for (const artifact of [...artifacts].reverse()) {
                if (pages.has(artifact.key)) continue;
                const page = await service.createPage(projectId, {
                  document: { ...artifact.document, parentId: null },
                  components: artifact.components ?? [],
                });
                pages.set(artifact.key, page.document.id);
              }
            }
            const result = {
              state: "seeded" as const,
              projectId,
              pages: Object.fromEntries(pages),
              locale: input.locale,
              seededAt: new Date().toISOString(),
            };
            // Commit the import receipt with the pages. It survives trash, purge and receipt-cache cleanup.
            if (library)
              await writeLibraryFiles(
                root,
                new Map([[sampleReceipt, Buffer.from(JSON.stringify(result))]]),
              );
            return result;
          },
          context,
        ),
      );
      await writeOnboarding(root, seeded);
      return seeded;
    } catch (error) {
      // The durable seeding marker remains available for the next launch.
      return {
        state: "failed",
        error: error instanceof Error ? error.message : String(error),
        failedAt: new Date().toISOString(),
      };
    }
  });
}
