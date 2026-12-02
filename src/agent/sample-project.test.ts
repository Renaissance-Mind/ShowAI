import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary } from "../core/open-library";
import { ContentLibrary } from "../core/content-library";
import { FileStore } from "../core/store";
import {
  readOnboarding,
  writeOnboarding,
  type SampleState,
} from "../core/onboarding";
import { mutateLibrary } from "../core/library-runtime";
import { withChangeContext } from "../core/history-context";
import { parseArtifact } from "../portable/validation.mjs";
import { visibleSamplePages } from "../studio/sample-project";
import { syncManager } from "../sync/manager";
import { seedSampleProject } from "./sample-project";
import { AgentService } from "./service";

const keys = ["kyoto", "attention", "foldable"] as const;
const samples = join(import.meta.dirname, "../../resources/samples");
const input = async (locale = "zh-CN") => ({
  name: "示例", // i18n-exempt: test fixture project name
  icon: "🧩",
  locale,
  pages: await Promise.all(
    keys.map(async (key) => ({
      key,
      artifact: await readFile(
        join(samples, locale, `${key}.showai.json`),
        "utf8",
      ),
    })),
  ),
});

async function withHome(test: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "showai-samples-"));
  try {
    await test(root);
  } finally {
    await syncManager(root).stop();
    await rm(root, { recursive: true, force: true });
  }
}

describe("sample project", () => {
  it("is created once in a new library and never comes back", () =>
    withHome(async (root) => {
      await openLibrary(root);
      expect((await readOnboarding(root))?.samples.state).toBe("pending");
      const store = new FileStore(root);
      const [first, concurrent] = await Promise.all([
        seedSampleProject(root, await input()),
        seedSampleProject(root, await input()),
      ]);
      expect(first?.state).toBe("seeded");
      expect(concurrent).toEqual(first);
      if (first?.state !== "seeded") throw new Error("not seeded");
      const projects = await store.listProjects();
      expect(projects.map((project) => project.name)).toEqual(["示例"]); // i18n-exempt: fixture
      const pages = await store.listPages(first.projectId);
      expect(pages.map((page) => page.id).sort()).toEqual(
        Object.values(first.pages).sort(),
      );
      const service = new AgentService({ root });
      const kyoto = await service.readPage(first.projectId, first.pages.kyoto);
      expect(JSON.stringify(kyoto)).toContain("trip-route-map");

      await store.updateProject(first.projectId, { archived: true });
      expect(await seedSampleProject(root, await input())).toEqual(first);
      await openLibrary(root);
      expect(await seedSampleProject(root, await input())).toEqual(first);
      expect((await store.listProjects({ includeArchived: true })).length).toBe(
        1,
      );
      expect((await store.listProjects()).length).toBe(0);
    }));

  it("creates the English sample pages in the documented order", () =>
    withHome(async (root) => {
      await openLibrary(root);
      const seeded = await seedSampleProject(root, {
        ...(await input("en")),
        name: "Examples",
      });
      if (seeded?.state !== "seeded") throw new Error("not seeded");
      const pages = await new FileStore(root).listPages(seeded.projectId);
      expect(
        pages
          .slice()
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((page) => page.id),
      ).toEqual(keys.map((key) => seeded.pages[key]));
      expect(pages.map((page) => page.title).sort()).toEqual([
        "Attention, step by step",
        "Kyoto in five days",
        "Which foldable to buy?",
      ]);
    }));

  it("leaves libraries that the App did not create untouched", () =>
    withHome(async (root) => {
      await new ContentLibrary(root).initialize();
      await openLibrary(root);
      expect(await readOnboarding(root)).toBeNull();
      expect(await seedSampleProject(root, await input("en"))).toBeNull();
      expect(await new FileStore(root).listProjects()).toEqual([]);
    }));

  it("resumes an old marker before any seed writes without adopting a namesake", () =>
    withHome(async (root) => {
      await openLibrary(root);
      const source = await input("en");
      const store = new FileStore(root);
      const userProject = await store.createProject({
        name: source.name,
        icon: source.icon,
      });
      await store.createPage(userProject.id, { title: "Kyoto in five days" });
      await writeOnboarding(root, {
        state: "seeding",
        startedAt: new Date().toISOString(),
      });
      const seeded = await seedSampleProject(root, source);
      if (seeded?.state !== "seeded") throw new Error(JSON.stringify(seeded));
      expect(seeded.projectId).not.toBe(userProject.id);
      expect(await store.listPages(userProject.id)).toHaveLength(1);
      expect(await store.listPages(seeded.projectId)).toHaveLength(3);
      expect(await seedSampleProject(root, source)).toEqual(seeded);
    }));

  it.each([
    { count: 0 },
    { count: 1 },
    { count: 3 },
    { count: 3, purge: "page" },
    { count: 3, purge: "project" },
  ])(
    "resumes the original system transaction with $count committed pages and purge=$purge",
    ({ count, purge }) =>
      withHome(async (root) => {
        await openLibrary(root);
        const source = await input("en");
        const service = new AgentService({ root });
        const context = {
          actor: { kind: "system" },
          channel: "system",
          message: "Create sample project",
        } as const;
        await writeOnboarding(root, {
          state: "seeding",
          startedAt: new Date().toISOString(),
        });
        const { projectId, saved } = await withChangeContext(context, () =>
          mutateLibrary(
            root,
            async () => {
              const project = await service.createProject(
                source.name,
                undefined,
                source.icon,
              );
              const saved: Record<string, string> = {};
              for (const sample of [...source.pages]
                .reverse()
                .slice(0, count)) {
                const { document, components } = parseArtifact(sample.artifact);
                saved[sample.key] = (
                  await service.createPage(project.id, { document, components })
                ).document.id;
              }
              return { projectId: project.id, saved };
            },
            context,
          ),
        );
        if (purge === "page") {
          const record = await service.store.readPage(projectId, saved.kyoto);
          await service.store.updatePageMetadata(
            projectId,
            saved.kyoto,
            { archived: true },
            record.hash,
            record.revision,
          );
          await service.store.purgeArchived([
            { kind: "page", projectId, pageId: saved.kyoto },
          ]);
          delete saved.kyoto;
        } else if (purge === "project") {
          await service.store.updateProject(projectId, { archived: true });
          await service.store.purgeArchived([{ kind: "project", projectId }]);
        }
        if (count === 3)
          await rm(join(root, "local", "receipts"), { recursive: true });
        const recovery = seedSampleProject(root, {
          ...source,
          pages: [...source.pages].reverse(),
        });
        if (purge === "project") {
          await expect(recovery).rejects.toMatchObject({ code: "CONFLICT" });
          expect(
            await service.store.listProjects({ includeArchived: true }),
          ).toEqual([]);
          return;
        }
        const seeded = await recovery;
        expect(seeded).toMatchObject({
          state: "seeded",
          projectId,
          pages: saved,
        });
        if (purge && seeded?.state === "seeded")
          expect(seeded.pages).toEqual(saved);
        expect(await service.store.listProjects()).toHaveLength(1);
        expect(await service.store.listPages(projectId)).toHaveLength(
          purge ? 2 : 3,
        );
        expect(await seedSampleProject(root, source)).toEqual(seeded);
      }),
  );

  it("keeps the committed IDs across an interrupted acknowledgement, trash, restore and purge", () =>
    withHome(async (root) => {
      await openLibrary(root);
      const source = await input("en");
      const seeded = await seedSampleProject(root, source);
      if (seeded?.state !== "seeded") throw new Error(JSON.stringify(seeded));
      const { projectId, pages, locale } = seeded;
      const interrupted = {
        state: "seeding",
        startedAt: seeded.seededAt,
        locale,
      } satisfies SampleState;
      const store = new FileStore(root);
      const cards = async () =>
        visibleSamplePages(seeded, await store.listPages(projectId)).map(
          ({ key, page }) => [key, page.title],
        );
      const kyoto = await store.readPage(projectId, pages.kyoto);
      const archived = await store.updatePageMetadata(
        projectId,
        pages.kyoto,
        { archived: true },
        kyoto.hash,
        kyoto.revision,
      );
      expect(await cards()).toHaveLength(2);
      const restored = await store.updatePageMetadata(
        projectId,
        pages.kyoto,
        { archived: false, title: "My Kyoto" },
        archived.hash,
        archived.revision,
      );
      expect((await cards())[0]).toEqual(["kyoto", "My Kyoto"]);
      await store.updatePageMetadata(
        projectId,
        pages.kyoto,
        { archived: true },
        restored.hash,
        restored.revision,
      );
      await store.purgeArchived([
        { kind: "page", projectId, pageId: pages.kyoto },
      ]);
      await rm(join(root, "local", "receipts"), { recursive: true });
      await writeOnboarding(root, interrupted);
      expect(await seedSampleProject(root, source)).toMatchObject({
        state: "seeded",
        projectId,
        pages,
      });
      expect(await cards()).toHaveLength(2);
      await store.updateProject(projectId, { archived: true });
      await store.purgeArchived([{ kind: "project", projectId }]);
      await writeOnboarding(root, interrupted);
      expect(await seedSampleProject(root, source)).toMatchObject({
        state: "seeded",
        projectId,
        pages,
      });
      expect(await store.listProjects({ includeArchived: true })).toEqual([]);
    }));

  it("keeps a new library pending when the input is not a page source", () =>
    withHome(async (root) => {
      await openLibrary(root);
      await expect(
        seedSampleProject(root, {
          name: "Examples",
          locale: "en",
          pages: [{ key: "kyoto", artifact: "{}" }],
        }),
      ).rejects.toThrow();
      expect((await readOnboarding(root))?.samples.state).toBe("pending");
      expect(await new FileStore(root).listProjects()).toEqual([]);
    }));
});
