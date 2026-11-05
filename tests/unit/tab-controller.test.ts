import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";

const requestTabRepaint = vi.fn();
vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => requestTabRepaint(),
}));

import {
  retryLoad,
  setIgnoredShown,
  setSearchQuery,
  setZoom,
} from "@/features/tab/controller";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.currentPage = 3;
  sessionState.showIgnored = false;
  sessionState.searchQuery = "";
  sessionState.zoom = 1;
});

describe("view actions", () => {
  it("toggles the ignored view and returns to page 1", () => {
    setIgnoredShown(true);
    expect(sessionState.showIgnored).toBe(true);
    expect(sessionState.currentPage).toBe(1);
    expect(requestTabRepaint).toHaveBeenCalled();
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
    expect(requestTabRepaint).toHaveBeenCalled();
  });

  it("retry is a no-op without an entity", () => {
    retryLoad();
    expect(requestTabRepaint).not.toHaveBeenCalled();
  });
});
