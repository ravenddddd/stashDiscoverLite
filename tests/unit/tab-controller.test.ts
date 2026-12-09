import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/discover-tab/state/session";

const requestTabRepaint = vi.fn();
vi.mock("@/features/discover-tab/data/runtime", () => ({
  requestTabRepaint: () => requestTabRepaint(),
}));

import {
  applySceneFilter,
  retryLoad,
  seedSceneCriteriaFromSession,
  setSceneState,
  setSearchQuery,
  setZoom,
  syncSceneStateFromCriteria,
} from "@/features/discover-tab/controller";
import { filterFromPage } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.currentPage = 3;
  sessionState.criteria = [];
  sessionState.sceneState = "normal";
  sessionState.sceneStateFrozen = false;
  sessionState.releasedOnly = true;
  sessionState.releasedFrozen = false;
  sessionState.includeOwned = true;
  sessionState.ownedFrozen = false;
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

  it("commits a search and returns to page 1", async () => {
    await setSearchQuery("abc");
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
    // Neither shape is one the quick control can draw; each keeps the value
    // it had until a press writes it back.
    expect(sessionState.releasedFrozen).toBe(true);
    expect(sessionState.sceneStateFrozen).toBe(true);
    expect(sessionState.releasedOnly).toBe(true);
    expect(sessionState.sceneState).toBe("normal");
  });

  it("unfreezes a criterion that is drawable again", () => {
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
        type: "library",
        value: ["owned"],
        modifier: "INCLUDES",
      }),
    ];
    sessionState.releasedOnly = false;
    sessionState.includeOwned = true;
    syncSceneStateFromCriteria();
    expect(sessionState.releasedFrozen).toBe(true);
    expect(sessionState.sceneStateFrozen).toBe(true);
    expect(sessionState.ownedFrozen).toBe(true);

    sessionState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "scene_state",
        value: ["wanted"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "library",
        value: ["missing"],
        modifier: "INCLUDES",
      }),
    ];
    syncSceneStateFromCriteria();

    expect(sessionState.releasedFrozen).toBe(false);
    expect(sessionState.sceneStateFrozen).toBe(false);
    expect(sessionState.ownedFrozen).toBe(false);
    expect(sessionState.releasedOnly).toBe(true);
    expect(sessionState.sceneState).toBe("wanted");
    expect(sessionState.includeOwned).toBe(false);
  });

  it("repairs a frozen criterion when its button is pressed", async () => {
    sessionState.criteria = [
      JSON.stringify({
        type: "scene_state",
        value: ["wanted", "ignored"],
        modifier: "INCLUDES",
      }),
    ];
    syncSceneStateFromCriteria();
    expect(sessionState.sceneStateFrozen).toBe(true);
    expect(sessionState.sceneState).toBe("normal");

    await setSceneState("normal");

    expect(sessionState.sceneStateFrozen).toBe(false);
    expect(criterionValues("scene_state")).toEqual(["normal"]);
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

  it("keeps a cleared list cleared, with the marker in the address", async () => {
    sessionState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
    ];
    sessionState.sceneState = "wanted";

    await applySceneFilter(
      filterFromPage({ criteria: [] }, FilmListFilterOptions)
    );

    // The bare `c=` marker is the reader clearing the list; a reload must not
    // seed the saved answers back over it (see `scene-criteria`).
    expect(sessionState.criteria).toEqual([""]);
    expect(sessionState.releasedOnly).toBe(false);
    // The cleared list shows every state; the one-value control cannot draw
    // that, so it freezes on the last state it drew.
    expect(sessionState.sceneState).toBe("wanted");
    expect(sessionState.sceneStateFrozen).toBe(true);
    expect(sessionState.includeOwned).toBe(true);
  });

  it("does not seed a cleared list from the session picks", () => {
    sessionState.criteria = [""];
    sessionState.releasedOnly = true;
    sessionState.sceneState = "wanted";

    seedSceneCriteriaFromSession();

    expect(sessionState.criteria).toEqual([""]);
  });
});
