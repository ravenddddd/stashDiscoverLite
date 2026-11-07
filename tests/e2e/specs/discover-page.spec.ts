import { expect, test } from "@playwright/test";

/**
 * The nav entry and the route shell are registered synchronously by the main
 * bundle, while the page itself arrives later in its own script — the two
 * halves are the part of this plugin most sensitive to load-order changes.
 */

test("the nav entry opens the Discover page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".sdr-nav-item")).toBeVisible({ timeout: 20_000 });
  await page.locator(".sdr-nav-item").click();

  await expect(page).toHaveURL(/\/plugins\/stashDiscover-ravend/);
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sdr-dp-page .sdr-dp-tab").first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a direct link renders the page module", async ({ page }) => {
  await page.goto("/plugins/stashDiscover-ravend");

  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sdr-dp-page .sdr-dp-tab").first()).toBeVisible({
    timeout: 30_000,
  });
});

/**
 * The shell test above passes even when the page fails to load a single
 * dataset — which is exactly how a broken source lookup once shipped. This one
 * waits for the overview's modules and fails on a load error.
 */
test("the overview renders modules instead of a load error", async ({
  page,
}) => {
  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });

  await expect(page.locator(".sdr-dp-sec").first()).toBeVisible({
    timeout: 30_000,
  });
  const states = await page.locator(".sdr-dp-state").allInnerTexts();
  for (const text of states) {
    expect(text).not.toMatch(/load failed|加载失败|読み込みに失敗/i);
  }
});

/**
 * The studios view builds its groups in the data layer; a missing free
 * identifier there surfaced as "unknown error" only after the tab was opened,
 * because the dataset's rejection is what paints it.
 */
test("the studios view renders without a load error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });
  await page
    .locator(".sdr-dp-tab", { hasText: /Studios|工作室/ })
    .first()
    .click();

  await expect(page.locator(".sdr-dp-content")).toBeVisible();
  const states = await page.locator(".sdr-dp-state").allInnerTexts();
  for (const text of states) {
    expect(text).not.toMatch(/failed|exception|未知|unknown error/i);
  }
  expect(errors).toEqual([]);
});
