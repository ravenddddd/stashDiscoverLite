import { expect, test } from "@playwright/test";

/**
 * Selection mode crosses the two modules that were split last: the shell owns
 * the toolbar that changes in place, the selection module owns the state and
 * the batch actions. This walks the seam — enter, leave, and the Escape key —
 * without touching any data.
 */
test("the toolbar becomes a selection bar and gives the row back", async ({
  page,
}) => {
  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sdr-dp-sec").first()).toBeVisible({
    timeout: 30_000,
  });

  const bar = page.locator(".sdr-dp-toolbar");
  await expect(bar).not.toHaveClass(/is-selecting/);

  await page.locator(".sdr-dp-selbtn").click();
  await expect(bar).toHaveClass(/is-selecting/);
  await expect(page.locator(".sdr-dp-selbar")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(bar).not.toHaveClass(/is-selecting/);
});
