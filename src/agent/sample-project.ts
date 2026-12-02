import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { withChangeContext } from "../core/history-context";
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
import { readLegacySampleProject, seedMessage } from "./legacy-sample-project";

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
const sampleReceipt = "imports/sample-project.json";
const seededSamples = z.object({
  state: z.literal("seeded"),
  projectId: z.string(),
  pages: z.record(z.string(), z.string()),
  locale: z.string(),
  seededAt: z.string(),
}) satisfies z.ZodType<Extract<SampleState, { state: "seeded" }>>;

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
    const legacy =
      state.state === "failed" || (state.state === "seeding" && !state.locale)
        ? await readLegacySampleProject(
            root,
            artifacts,
            state.state === "seeding" ? state.startedAt : undefined,
          )
        : undefined;
    if (!legacy)
      await writeOnboarding(root, {
        state: "seeding",
        startedAt:
          state.state === "seeding"
            ? state.startedAt
            : new Date().toISOString(),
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
              (legacy.fillMissing &&
                (await service.store.listProjects({ projectIds: [projectId] }))
                  .length > 0);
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
