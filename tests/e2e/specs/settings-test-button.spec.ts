import { expect, test } from "@playwright/test";

/**
 * The Test button is injected into the plugin's settings card by a
 * SettingGroup patch, so it only exists if that patch survives the load order.
 * Clicking it runs the real connection checks — all read-only.
 */
test("the plugin card shows the Test button and its dialog", async ({
  page,
}) => {
  await page.goto("/settings?tab=plugins");

  const trigger = page.locator(".sdr-test-btn");
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await trigger.click();

  await expect(page.locator(".sdr-test-panel")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator(".sdr-test-row").first()).toBeVisible({
    timeout: 40_000,
  });
  // The title is translated, so assert presence rather than the language.
  await expect(page.locator(".sdr-test-title")).not.toBeEmpty();
});
