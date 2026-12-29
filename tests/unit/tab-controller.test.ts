import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/discover-tab/state/session";

const requestTabRepaint = vi.fn();
vi.mock("@/features/discover-tab/data/runtime", () => ({
  requestTabRepaint: () => requestTabRepaint(),
}));

import {
  applySceneFilter,
  retryLoad,
  seedSceneCriteriaFromSettings,
  setSearchQuery,
} from "@/features/discover-tab/controller";
import { filterFromPage } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.currentPage = 3;
  sessionState.criteria = [];
  sessionState.searchQuery = "";
});

describe("view actions", () => {
  it("commits a search and returns to page 1", async () => {
    await setSearchQuery("abc");
    expect(sessionState.searchQuery).toBe("abc");
    expect(sessionState.currentPage).toBe(1);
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
        value: ["wanted", "hidden"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "cache",
        value: ["cached"],
        modifier: "INCLUDES",
      }),
    ];

    seedSceneCriteriaFromSettings({});

    // The shared filter's own entries are the request's truth; seeding fills
    // only what it did not name.
    expect(criterionValues("released")).toEqual(["upcoming"]);
    expect(criterionValues("scene_state")).toEqual(["wanted", "hidden"]);
    expect(criterionValues("cache")).toEqual(["cached"]);
    expect(criterionValues("library")).toEqual(["missing"]);
  });

  it("fills only the entries an address does not name", () => {
    sessionState.criteria = [
      JSON.stringify({
        type: "scene_state",
        value: ["wanted"],
        modifier: "INCLUDES",
      }),
    ];

    seedSceneCriteriaFromSettings({});

    expect(criterionValues("released")).toEqual(["released"]);
    expect(criterionValues("scene_state")).toEqual(["wanted"]);
    expect(criterionValues("library")).toEqual(["missing"]);
    // The stored-rows scope has no saved answer: a read implies it, a fresh
    // list does not carry it.
    expect(criterionValues("cache")).toBeUndefined();
  });

  it("does not seed a cleared list from the saved answers", () => {
    sessionState.criteria = [""];

    seedSceneCriteriaFromSettings({});

    expect(sessionState.criteria).toEqual([""]);
  });

  it("keeps a cleared list cleared, with the marker in the address", async () => {
    sessionState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
    ];

    await applySceneFilter(
      filterFromPage({ criteria: [] }, FilmListFilterOptions)
    );

    // The bare `c=` marker is the reader clearing the list; a reload must not
    // seed the saved answers back over it (see `scene-criteria`).
    expect(sessionState.criteria).toEqual([""]);
  });
});
