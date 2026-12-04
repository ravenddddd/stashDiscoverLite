import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";

const requestTabRepaint = vi.fn();
vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => requestTabRepaint(),
}));

import {
  retryLoad,
  seedSceneCriteriaFromSession,
  setSceneState,
  setSearchQuery,
  setZoom,
  syncSceneStateFromCriteria,
} from "@/features/tab/controller";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.currentPage = 3;
  sessionState.sceneState = "normal";
  sessionState.searchQuery = "";
  sessionState.zoom = 1;
});

describe("view actions", () => {
  it("cycles the scene filter and returns to page 1", async () => {
    await setSceneState("wanted");
    expect(sessionState.sceneState).toBe("wanted");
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

function criterionValues(type: string): unknown {
  const entry = sessionState.criteria
    .map((value) => JSON.parse(value) as { type?: string; value?: unknown })
    .find((candidate) => candidate.type === type);
  return entry?.value;
}

describe("seeding the window and the state", () => {
  it("keeps a shared filter's multi-valued criteria", () => {
    sessionState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["upcoming"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "scene_state",
        value: ["wanted", "ignored"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "cache",
        value: ["cached"],
        modifier: "INCLUDES",
      }),
    ];
    syncSceneStateFromCriteria();

    seedSceneCriteriaFromSession();

    // The display collapses to one state, but the request must not: a deep
    // link's own filter is what the tab was asked to show.
    expect(criterionValues("released")).toEqual(["upcoming"]);
    expect(criterionValues("scene_state")).toEqual(["wanted", "ignored"]);
    expect(criterionValues("cache")).toEqual(["cached"]);
  });

  it("fills only the entries an address does not name", () => {
    sessionState.criteria = [];
    sessionState.releasedOnly = true;
    sessionState.sceneState = "wanted";

    seedSceneCriteriaFromSession();

    expect(criterionValues("released")).toEqual(["released"]);
    expect(criterionValues("scene_state")).toEqual(["wanted"]);
    // The stored-rows scope has no saved answer: a read implies it, a fresh
    // list does not carry it.
    expect(criterionValues("cache")).toBeUndefined();
  });
});
