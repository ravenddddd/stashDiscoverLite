// @vitest-environment jsdom
/**
 * Re-selecting the view already on screen resets the page; a paged list has
 * to re-read that window, or the pager and the address say page one while the
 * dataset still holds the page the reader was on.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ensureData = vi.hoisted(() => vi.fn());
vi.mock("@/features/discover/page-data", () => ({
  ensureData,
  refreshDatasets: vi.fn(),
  viewDataKeys: (view: string) =>
    view === "overview" ? ["subscribed", "newest", "trending"] : [view],
}));

import { switchView } from "@/features/discover/page";
import { pageState } from "@/features/discover/state";

beforeEach(() => {
  vi.clearAllMocks();
  pageState.view = "newest";
  pageState.scenesMode = "newest";
  pageState.page = 1;
  pageState.d = {};
});

describe("re-selecting the active view", () => {
  it("re-reads the window it resets to page one", () => {
    pageState.page = 3;
    pageState.d = { newest: { items: [] } };

    switchView("newest");

    expect(pageState.page).toBe(1);
    expect(ensureData).toHaveBeenCalledWith(["newest"], true);
  });

  it("does not force a read while it is already on page one", () => {
    switchView("newest");

    expect(ensureData).toHaveBeenCalledWith(["newest"], false);
  });
});

describe("entering the overview", () => {
  it("re-reads the datasets it shares with the paged views", () => {
    // Latest and Trending read the same datasets the paged views do, which
    // may hold a page window or a filtered read.
    switchView("overview");

    expect(ensureData).toHaveBeenCalledWith(["newest", "trending"], true);
    expect(ensureData).toHaveBeenCalledWith(["subscribed"], false);
  });
});
