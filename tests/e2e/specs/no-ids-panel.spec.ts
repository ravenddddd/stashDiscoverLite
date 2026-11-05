import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";

/**
 * A performer with no stash-box links cannot be queried. The plugin says so in
 * a panel and offers the inline lookup, which is the only way to fix it without
 * leaving the page. The lookup expands after its entry button is pressed.
 */
test("explains a performer with no stash-box ID and offers the lookup", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await openPerformer(page, "2");
  await openDiscoverTab(page);

  await expect(
    page.getByText("This performer has no stash-box ID")
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Look them up on the source" })
    .click();

  await expect(page.locator(".sdr-find")).toBeVisible();
  await expect(page.locator(".sdr-find-row input")).toBeVisible();
});
