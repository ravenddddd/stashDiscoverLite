import { expect, test } from "@playwright/test";

/**
 * The ignored manager has no tab of its own: it is reached from the settings
 * view's first card. This guards that entry and the view's own chrome.
 */
test("the ignored manager opens from the settings view", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/plugins/stashDiscover-ravend");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sdr-dp-tab").first()).toBeVisible({
    timeout: 20_000,
  });

  await page
    .locator(".sdr-dp-tab", { hasText: /设置|Settings/ })
    .first()
    .click();
  await page
    .locator("button", { hasText: /Manage ignored|管理/ })
    .first()
    .click();

  await expect(page.locator(".sdr-dp-ignhead")).toBeVisible({
    timeout: 10_000,
  });
  const tabs = page.locator(".sdr-dp-igntabs .sdr-dp-tab");
  await expect(tabs.first()).toBeVisible();
  expect(await tabs.allInnerTexts()).toEqual([
    expect.stringContaining("0"),
    expect.stringContaining("0"),
  ]);
  expect(errors).toEqual([]);
});
