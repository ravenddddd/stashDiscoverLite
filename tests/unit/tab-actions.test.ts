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

import { retryLoad, setIgnoredShown } from "@/features/tab/actions";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.currentPage = 3;
  sessionState.showIgnored = false;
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
});
