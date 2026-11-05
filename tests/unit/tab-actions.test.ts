import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";

const loadMissingScenes = vi.fn(() => Promise.resolve());
vi.mock("@/features/tab/data/paging", () => ({
  loadMissingScenes: () => loadMissingScenes(),
}));

const requestTabRepaint = vi.fn();
vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => requestTabRepaint(),
}));

import {
  retryLoad,
  setIgnoredShown,
  setSearchQuery,
  setZoom,
} from "@/features/tab/actions";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.currentPage = 3;
  sessionState.showIgnored = false;
  sessionState.searchQuery = "";
  sessionState.zoom = 1;
});

describe("tab actions", () => {
  it("toggles the ignored view and returns to page 1", () => {
    setIgnoredShown(true);
    expect(sessionState.showIgnored).toBe(true);
    expect(sessionState.currentPage).toBe(1);
    expect(requestTabRepaint).toHaveBeenCalled();
  });

  it("retries the catalog read", () => {
    retryLoad();
    expect(loadMissingScenes).toHaveBeenCalled();
  });

  it("commits a search and returns to page 1", () => {
    setSearchQuery("abc");
    expect(sessionState.searchQuery).toBe("abc");
    expect(sessionState.currentPage).toBe(1);
    expect(requestTabRepaint).toHaveBeenCalled();
  });

  it("updates the zoom without re-querying", () => {
    setZoom(2);
    expect(sessionState.zoom).toBe(2);
    expect(loadMissingScenes).not.toHaveBeenCalled();
    expect(requestTabRepaint).toHaveBeenCalled();
  });
});
