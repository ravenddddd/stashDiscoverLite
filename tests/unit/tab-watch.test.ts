// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { sessionState } from "@/features/tab/state/session";
import { resetPerformerState } from "@/features/tab/watch";

beforeEach(() => {
  Object.assign(sessionState, {
    performerId: "1",
    entityType: "performer",
    cachedMissing: [{ scene: {} }],
    viewState: "content",
    loadInitiated: true,
    searchQuery: "abc",
    tabTotal: 23515,
    tabOwned: 20,
    tabComplete: true,
    tabStored: 100,
    tabPages: 1,
    pageLoading: true,
  });
});

describe("resetPerformerState", () => {
  it("forgets the previous entity's counts and read state", () => {
    resetPerformerState();

    expect(sessionState.performerId).toBeNull();
    expect(sessionState.cachedMissing).toEqual([]);
    expect(sessionState.loadInitiated).toBe(false);
    expect(sessionState.searchQuery).toBe("");
    // The counts were the previous entity's: a new page must not paint them.
    expect(sessionState.tabTotal).toBe(0);
    expect(sessionState.tabOwned).toBe(0);
    expect(sessionState.tabComplete).toBe(false);
    expect(sessionState.tabStored).toBe(0);
    expect(sessionState.tabPages).toBe(0);
    expect(sessionState.pageLoading).toBe(false);
  });
});
