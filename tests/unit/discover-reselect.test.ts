// @vitest-environment jsdom
/**
 * Every entry into a view names the datasets it draws, and leaves the read
 * policy to one place: `enterDatasets` refreshes behind rows whose question is
 * unchanged, reads in front of a changed window, and loads a cold key.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enterDatasets: vi.fn(),
  ensureData: vi.fn(),
}));

vi.mock("@/features/discover/page-data", () => ({
  enterDatasets: (...args: unknown[]) => mocks.enterDatasets(...args),
  ensureData: (...args: unknown[]) => mocks.ensureData(...args),
  loadDataset: vi.fn(),
  refreshDatasets: vi.fn(),
  viewDataKeys: (view: string) =>
    view === "overview" ? ["subscribed", "newest", "trending"] : [view],
}));

import { switchView } from "@/features/discover/page";
import {
  pageSnapshot,
  seedPageDatasets,
  setPageNavigation,
  setPageQuery,
} from "./helpers/page-store";

beforeEach(() => {
  vi.clearAllMocks();
  setPageNavigation({ view: "newest" });
  setPageNavigation({ scenesMode: "newest" });
  setPageQuery({ page: 1 });
  seedPageDatasets({});
});

describe("re-selecting the active view", () => {
  it("resets the page and names the view's datasets", () => {
    setPageQuery({ page: 3 });
    seedPageDatasets({ newest: { items: [] } });

    switchView("newest");

    expect(pageSnapshot().page).toBe(1);
    // The read policy lives in enterDatasets: the page reset changed the
    // window, so it reads in front of the old page's rows.
    expect(mocks.enterDatasets).toHaveBeenCalledWith(["newest"]);
  });

  it("names them when it is already on page one", () => {
    switchView("newest");

    // The rows' question is unchanged; enterDatasets refreshes behind them.
    expect(mocks.enterDatasets).toHaveBeenCalledWith(["newest"]);
  });
});

describe("entering the overview", () => {
  it("names every module's dataset in one entry", () => {
    switchView("overview");

    // No shared-dataset special case: each key enters under its own window
    // (the modules read 25, the feeds their page size).
    expect(mocks.enterDatasets).toHaveBeenCalledWith([
      "subscribed",
      "newest",
      "trending",
    ]);
  });
});
