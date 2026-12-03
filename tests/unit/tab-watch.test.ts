// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";
import { onUrlChange, resetPerformerState } from "@/features/tab/watch";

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
    tabStoredWhole: true,
    tabStored: 100,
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
    expect(sessionState.tabStoredWhole).toBe(false);
    expect(sessionState.tabStored).toBe(0);
    expect(sessionState.pageLoading).toBe(false);
  });
});

describe("onUrlChange", () => {
  it("keeps the read state for the same entity", () => {
    vi.useFakeTimers();
    try {
      sessionState.performerId = "5";
      sessionState.entityType = "performer";
      sessionState.loadInitiated = true;
      window.history.replaceState({}, "", "/performers/5");

      onUrlChange();

      expect(sessionState.loadInitiated).toBe(true);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("resets when the same id belongs to another entity type", () => {
    // Stash ids are per table: performer 5 and studio 5 are different
    // entities, and the tab must not keep the performer's read state.
    vi.useFakeTimers();
    try {
      sessionState.performerId = "5";
      sessionState.entityType = "studio";
      sessionState.loadInitiated = true;
      sessionState.criteria = [
        JSON.stringify({
          type: "released",
          modifier: "INCLUDES",
          value: ["released"],
        }),
      ];
      window.history.replaceState({}, "", "/performers/5");

      onUrlChange();

      expect(sessionState.entityType).toBe("performer");
      expect(sessionState.performerId).toBe("5");
      expect(sessionState.loadInitiated).toBe(false);
      expect(sessionState.criteria).toEqual([]);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
