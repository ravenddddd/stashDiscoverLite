import { expect, test } from "@playwright/test";

/**
 * The Discover page's scene grids are React roots mounted into a vanilla
 * renderer. The test instance has no linked performers and no box key, so the
 * live data path would stay empty; this stubs the page's bridge before the
 * main bundle publishes it, which exercises the real dataset -> pipeline ->
 * card path with fixtures.
 *
 * The stub has to be installed as `window.SDR` is assigned: the page starts
 * its first fetch as soon as it loads, and an in-flight load makes the forced
 * refresh a no-op.
 */
const SEED = () => {
  type Bridge = {
    callGQL: (query: string, variables?: unknown) => Promise<unknown>;
    callBoxSceneList: unknown;
    callBoxPerformerList: unknown;
    getStashBoxes(): Promise<Array<{ endpoint: string }>>;
    [key: string]: unknown;
  };
  const scene = {
    id: "scene-e2e",
    code: "E2E-001",
    title: "E2E Scene",
    release_date: "2026-10-01",
    duration: 1800,
    studio: { id: "studio-e2e", name: "E2E Studio" },
    performers: [{ performer: { id: "box-perf-1", name: "E2E Performer" } }],
    tags: [],
    images: [{ url: "https://example.test/cover.jpg" }],
  };

  let sdr: Bridge | undefined;
  Object.defineProperty(window, "SDR", {
    configurable: true,
    get: () => sdr,
    set: (value: Bridge) => {
      sdr = value;
      const real = value.callGQL.bind(value);
      value.callBoxSceneList = () =>
        Promise.resolve({ scenes: [scene], count: 1, hasMore: false });
      value.callBoxPerformerList = () => Promise.resolve({ performers: [] });
      value.callGQL = async (query: string, variables?: unknown) => {
        if (query.includes("findPerformers")) {
          const boxes = await value.getStashBoxes();
          const endpoint = boxes[0]?.endpoint ?? "";
          return {
            findPerformers: {
              performers: [
                {
                  id: "1",
                  name: "E2E Performer",
                  favorite: false,
                  image_path: null,
                  stash_ids: [{ endpoint, stash_id: "box-perf-1" }],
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
  await page.addInitScript(SEED);

  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });

  const card = page.locator(".sdr-dp-page .sdr-scene-card").first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator(".video-section.thumbnail-section")).toHaveCount(1);
  await expect(card).toContainText("E2E Scene");

  expect(errors).toEqual([]);
});
