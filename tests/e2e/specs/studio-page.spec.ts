import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { STASH_ID, removeCatalogScenes, seedCatalog } from "../store";

/**
 * The studio page is the performer page's twin: a header from the source's
 * record and the studio's works under it. The source call is answered by the
 * router, so the spec never leaves the test instance.
 */
test("a studio page renders its header, tabs and works", async ({ page }) => {
  await removeCatalogScenes(page, ["box-studio-1"]);
  await seedCatalog(page, [
    {
      id: "box-studio-1",
      code: "ABC-901",
      title: "A Studio's Scene",
      release_date: "2026-10-02",
      duration: 1800,
      studio: { id: "studio-1", name: "Test Studio" },
      performers: [{ id: STASH_ID, name: "Test Performer", gender: "FEMALE" }],
      images: ["https://example.test/cover.jpg"],
    },
  ]);
  await installGraphQLRouter(page);

  await page.goto(
    "/plugins/stashDiscoverLite/studio/studio-1?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
  );

  // Header: the name, the alias line, the source links and the parent studio.
  await expect(page.locator("#studio-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".studio-name")).toHaveText("Test Studio");
  // The studio is source-only here, so its name carries the cloud.
  await expect(page.locator("#studio-page .sdl-title-cloud")).toHaveCount(1);
  await expect(page.locator(".alias-head")).toHaveText("Test Alias");
  // The fixture carries no logo: Stash's default studio image stands in.
  await expect(page.locator("#studio-page img.logo")).toHaveAttribute(
    "src",
    /studio\.svg/
  );
  await expect(page.locator(".detail-item.urls a").first()).toHaveAttribute(
    "href",
    "https://studio.test/"
  );
  const parent = page.locator(".detail-item.parent_studios a");
  await expect(parent).toHaveText("Parent Studio");
  await expect(parent).toHaveAttribute(
    "href",
    /\/plugins\/stashDiscoverLite\/studio\/studio-parent/
  );
  // The source pill is how the box page is still reachable.
  await expect(page.locator(".stash-id-pill a").first()).toHaveAttribute(
    "href",
    /stashdb\.org\/studios\/studio-1/
  );

  // Tabs and the works list.
  const tabs = page.locator("#studio-page .studio-tabs .nav-link");
  await expect(tabs).toHaveCount(2);
  await expect(page.locator(".sdl-dp-content .sdl-scene-card")).toHaveCount(1);

  // The tab is a path segment, as on Stash's own studio page.
  await tabs.nth(0).click();
  await expect(page).toHaveURL(/\/studio\/studio-1\/recent\?endpoint=/);

  await removeCatalogScenes(page, ["box-studio-1"]);
});
