import { expect, test } from "@playwright/test";
import { removeCatalogScenes, seedCatalog, type SeedScene } from "../store";

/** A source of the spec's own, so the real catalog cannot contribute cards. */
const E2E_BOX = "https://e2e.test/graphql";

/**
 * The Discover page reads its films and rankings from the server store now, so
 * the spec seeds the catalog and points the page at that source instead of
 * stubbing a live box client.
 */
const SCENE: SeedScene = {
  id: "scene-e2e",
  code: "E2E-001",
  title: "E2E Scene",
  release_date: "2026-11-01",
  duration: 1800,
  studio: { id: "studio-e2e", name: "E2E Studio" },
  performers: [{ id: "box-perf-1", name: "E2E Performer" }],
  tags: [],
  images: [],
};

const SEED = (boxEndpoint: string) => {
  type Bridge = {
    callGQL: (query: string, variables?: unknown) => Promise<unknown>;
    getStashBoxes(): Promise<Array<{ endpoint: string }>>;
    [key: string]: unknown;
  };

  let sdr: Bridge | undefined;
  Object.defineProperty(window, "SDR", {
    configurable: true,
    get: () => sdr,
    set: (value: Bridge) => {
      sdr = value;
      const real = value.callGQL.bind(value);
      value.getStashBoxes = () =>
        Promise.resolve([{ endpoint: boxEndpoint, name: "StashDB" }]);
      value.callGQL = async (query: string, variables?: unknown) => {
        if (query.includes("findPerformers")) {
          return {
            findPerformers: {
              performers: [
                {
                  id: "1",
                  name: "E2E Performer",
                  favorite: false,
                  image_path: null,
                  stash_ids: [
                    { endpoint: boxEndpoint, stash_id: "box-perf-1" },
                  ],
                },
              ],
            },
          };
        }
        if (query.includes("findStudios")) {
          return { findStudios: { studios: [] } };
        }
        if (query.includes("findScenes")) {
          return { findScenes: { scenes: [] } };
        }
        return real(query, variables);
      };
    },
  });
};

test("renders the native card", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seedCatalog(page, [SCENE], E2E_BOX);
  await page.addInitScript(SEED, E2E_BOX);

  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });

  const card = page.locator(".sdr-dp-page .sdr-scene-card").first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator(".video-section.thumbnail-section")).toHaveCount(1);
  await expect(card).toContainText("E2E Scene");

  expect(errors).toEqual([]);
  await removeCatalogScenes(page, ["scene-e2e"], E2E_BOX);
});
