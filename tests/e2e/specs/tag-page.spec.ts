import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { STASH_ID, removeCatalogScenes, seedCatalog } from "../store";

/**
 * The tag page is the other entity pages' twin: a header from the source's
 * record and the tag's works under it. The source call is answered by the
 * router, so the spec never leaves the test instance.
 */
test("a tag page renders its header, tabs and works", async ({ page }) => {
  await removeCatalogScenes(page, ["box-tag-1"]);
  await seedCatalog(page, [
    {
      id: "box-tag-1",
      code: "ABC-902",
      title: "A Tagged Scene",
      release_date: "2026-10-02",
      duration: 1800,
      studio: { id: "studio-tag", name: "Test Studio" },
      performers: [{ id: STASH_ID, name: "Test Performer", gender: "FEMALE" }],
      tags: [{ id: "tag-1", name: "Test Tag" }],
      images: ["https://example.test/cover.jpg"],
    },
  ]);
  await installGraphQLRouter(page);

  await page.goto(
    "/plugins/stashDiscoverLite/tag/tag-1?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
  );

  await expect(page.locator("#tag-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".tag-name")).toHaveText("Test Tag");
  await expect(page.locator(".alias-head")).toHaveText("Test Alias");
  // The fixture carries no logo: Stash's default tag glyph stands in.
  await expect(page.locator("#tag-page img.logo")).toHaveAttribute(
    "src",
    /tag\.svg/
  );
  await expect(
    page.locator(".detail-item.description .detail-item-value")
  ).toHaveText("About the tag.");
  // The tag is source-only here, so its name carries the cloud.
  await expect(page.locator("#tag-page .sdl-title-cloud")).toHaveCount(1);
  // The source pill is how the box page is still reachable.
  await expect(page.locator(".stash-id-pill a").first()).toHaveAttribute(
    "href",
    /stashdb\.org\/tags\/tag-1/
  );

  const tabs = page.locator("#tag-page .tag-tabs .nav-link");
  await expect(tabs).toHaveCount(2);
  await expect(page.locator(".sdl-dp-content .sdl-scene-card")).toHaveCount(1);

  // The tab is a path segment, as on the other entity pages.
  await tabs.nth(0).click();
  await expect(page).toHaveURL(/\/tag\/tag-1\/recent\?endpoint=/);

  await removeCatalogScenes(page, ["box-tag-1"]);
});
