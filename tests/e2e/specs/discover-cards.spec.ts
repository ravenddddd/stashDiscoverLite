import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import {
  BOX,
  removeCatalogScenes,
  seedCatalog,
  type SeedScene,
} from "../store";

/**
 * The Discover page reads its films from the server store, so the spec seeds
 * the catalog and lets the router answer everything else. The router's
 * configuration fixture serves one stash-box (stashdb), which is the endpoint
 * the page reads.
 */
const SCENE_ID = "0000e2e0-0000-4000-8000-000000000000";
const SCENE: SeedScene = {
  // Ties on release_date are broken by scene id; this one sorts before every
  // real row, so the seeded card lands on the page's first slice.
  id: SCENE_ID,
  code: "E2E-001",
  title: "E2E Scene",
  release_date: "2026-12-31",
  duration: 1800,
  studio: { id: "studio-e2e", name: "E2E Studio" },
  performers: [{ id: "box-perf-1", name: "E2E Performer" }],
  tags: [],
  images: [],
};

function todayStr(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * The newest date the instance's released filter accepts.
 *
 * The server decides "released" against its own clock, which can be a day
 * behind the browser's; the newest stored released row is the safest anchor.
 */
async function newestReleasedDate(
  page: import("@playwright/test").Page,
  endpoint: string
): Promise<string> {
  const response = await page.request.post("/graphql", {
    data: {
      query:
        "mutation($id:ID!,$a:Map!){runPluginOperation(plugin_id:$id,args:$a)}",
      variables: {
        id: "stashDiscover-ravend",
        a: {
          mode: "store",
          op: "catalog.scenes",
          payload: { endpoint, released_only: true, limit: 1 },
        },
      },
    },
  });
  const body = (await response.json()) as {
    data?: {
      runPluginOperation?: { scenes?: Array<{ release_date?: string }> };
    };
  };
  const date = body.data?.runPluginOperation?.scenes?.[0]?.release_date;
  return typeof date === "string" && date ? date : todayStr();
}

test("renders the native card", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await installGraphQLRouter(page);
  const releaseDate = await newestReleasedDate(page, BOX);
  await seedCatalog(page, [{ ...SCENE, release_date: releaseDate }], BOX);

  await page.goto("/plugins/stashDiscoverLite");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });

  // The instance's catalog is shared with the user's own rows, so the seeded
  // card is found by its title rather than by position.
  const card = page
    .locator(".sdr-dp-page .sdr-scene-card", { hasText: "E2E Scene" })
    .first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator(".video-section.thumbnail-section")).toHaveCount(1);
  await expect(card).toContainText("E2E Scene");

  expect(errors).toEqual([]);
  await removeCatalogScenes(page, [SCENE_ID], BOX);
});
