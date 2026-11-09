import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";
import {
  STASH_ID,
  removeCatalogScenes,
  replaceOwned,
  seedCatalog,
} from "../store";

/**
 * The card opens the scene modal, which fills its metadata from the box's own
 * `findScene` rather than from the list page's projection.
 */
test("opens the scene modal with box metadata and closes it", async ({
  page,
}) => {
  await removeCatalogScenes(page, ["box-2"]);
  await seedCatalog(page, [
    {
      id: "box-2",
      code: "ABC-002",
      title: "Unowned Scene",
      release_date: "2026-10-02",
      production_date: "2026-10-01",
      director: "Director A",
      duration: 1800,
      studio: { id: "studio-1", name: "Test Studio" },
      performers: [{ id: STASH_ID, name: "Test Performer", gender: "FEMALE" }],
      tags: [{ id: "tag-1", name: "Tag One" }],
      urls: [
        {
          url: "https://dahlia-av.jp/works/dldss561/",
          site: "DAHLIA",
        },
      ],
      images: [
        "https://example.test/cover.jpg",
        // The store keeps only the first entry; this one is trimmed.
        "https://example.test/shot.jpg",
      ],
    },
  ]);
  await replaceOwned(page, ["code:abc-001"]);
  await installGraphQLRouter(page);

  // The fixture image URLs must actually load, otherwise the list probe drops
  // the second slide as failed and the carousel only has one.
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
  );
  await page.route("https://example.test/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: pixel })
  );

  // Opening a scene must not reach a stash-box: everything it shows comes from
  // the shadow catalog. Requests are still intercepted by the router above, so
  // this catches the attempt even though it would be fulfilled locally.
  const boxRequests: string[] = [];
  const shotRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/stashdb\.org|javstash\.org|theporndb\.net/.test(url)) {
      boxRequests.push(url);
    }
    // r18/DMM are the backend's business now; the page must not request them.
    if (/r18\.dev|dmm\.co\.jp|pics\.dmm/.test(url)) {
      shotRequests.push(url);
    }
  });

  await openPerformer(page, "1");
  await openDiscoverTab(page);

  await page.locator(".sdr-tab-pane .sdr-scene-card").first().click();

  await expect(page.locator(".sdr-scene-modal")).toBeVisible();
  await expect(page.locator(".sdr-scene-modal .modal-title")).toHaveText(
    "Unowned Scene"
  );
  await expect(page.locator(".sdr-scene-modal")).toContainText("ABC-002");
  await expect(page.locator(".sdr-scene-modal")).toContainText("Director A");
  await expect(page.locator(".sdr-scene-modal")).toContainText("DAHLIA");
  // The studio is a native card beside the performers, not a metadata line.
  await expect(page.locator(".sdr-scene-modal .sdr-studio-card")).toContainText(
    "Test Studio"
  );
  expect(boxRequests).toEqual([]);
  expect(shotRequests).toEqual([]);

  // The action row's glyphs come from Stash's Font Awesome namespace, so a
  // name that this Stash version does not ship would silently drop them. Two
  // buttons carry one: search and want.
  await expect(
    page.locator(".sdr-modal-acts .btn > .sdr-dp-bico svg")
  ).toHaveCount(2);
  await expect(
    page.locator(".sdr-modal-acts .sdr-want-btn .sdr-dp-bico svg")
  ).toHaveCount(1);
  await expect(
    page.locator(".sdr-modal-acts .sdr-ban-btn .sdr-dp-banico svg")
  ).toHaveCount(1);

  // The carousel is Stash's Bootstrap one. Only the cover was stored, so there
  // is a single slide and the controls and indicators stay hidden. The image
  // is served through the plugin's own cache route, not the box URL.
  await expect(page.locator(".sdr-carousel")).toHaveCount(1);
  await expect(
    page.locator(".sdr-carousel .carousel-item.active img")
  ).toHaveAttribute("src", /assets\/cache\//);
  await expect(page.locator(".sdr-carousel .carousel-indicators")).toHaveCount(
    0
  );

  // Performers are native cards; clicking one opens the source page in a new
  // tab, so nothing floats over the dialog.
  await expect(
    page.locator(".sdr-scene-modal .sdr-performer-tile")
  ).toHaveCount(1);
  // Record window.open instead of letting it navigate: the source is not
  // reachable from the test browser, which would leave a chrome-error page.
  await page.evaluate(() => {
    (window as unknown as { __sdrOpened?: string }).__sdrOpened = "";
    window.open = ((url?: string | URL) => {
      (window as unknown as { __sdrOpened?: string }).__sdrOpened = String(
        url ?? ""
      );
      return null;
    }) as typeof window.open;
  });
  await page.locator(".sdr-scene-modal .sdr-performer-tile").first().click();
  expect(
    await page.evaluate(
      () => (window as unknown as { __sdrOpened?: string }).__sdrOpened
    )
  ).toContain("/plugins/stashDiscoverLite/performer/");

  // Stash's Bootstrap renders the header's close control as a plain button.
  await page.locator(".sdr-scene-modal .modal-header button").first().click();
  await expect(page.locator(".sdr-scene-modal")).toHaveCount(0);

  // Escape closes the native modal too.
  await page.locator(".sdr-tab-pane .sdr-scene-card").first().click();
  await expect(page.locator(".sdr-scene-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sdr-scene-modal")).toHaveCount(0);

  // A backdrop click closes; the modal element itself is the backdrop area.
  await page.locator(".sdr-tab-pane .sdr-scene-card").first().click();
  await expect(page.locator(".sdr-scene-modal")).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.locator(".sdr-scene-modal")).toHaveCount(0);

  await removeCatalogScenes(page, ["box-2"]);
});
