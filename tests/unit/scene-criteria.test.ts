import { describe, expect, it } from "vitest";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import {
  cachedOnlyOf,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import { criterionValuesOf } from "@/features/filter/criteria";
import { filterFromPage } from "@/features/filter/host";
import {
  criteriaSeeded,
  readSceneCriteria,
  seedSceneCriteria,
} from "@/features/filter/scene-criteria";

const defaults = {
  released: ["released"],
  scene_state: ["normal"],
  library: ["missing"],
};

function model(criteria: string[] = []) {
  return filterFromPage({ criteria }, FilmListFilterOptions);
}

describe("the scene state criterion", () => {
  it("maps the pre-1.1 ignored spelling to hidden", () => {
    const old = model([
      JSON.stringify({
        type: "scene_state",
        value: ["ignored"],
        modifier: "INCLUDES",
      }),
    ]);
    expect(criterionValuesOf(old, "scene_state")).toEqual(["hidden"]);
  });
});

describe("criteriaSeeded", () => {
  it("tells a fresh list from one that names its own answers", () => {
    expect(criteriaSeeded([])).toBe(false);
    // A bare `c=` is the cleared marker: the reader emptied the list, and the
    // defaults must not be seeded over it.
    expect(criteriaSeeded([""])).toBe(true);
    // The view can render before the page's address sync; the address still
    // says the list is the reader's.
    expect(criteriaSeeded([], "?c=")).toBe(true);
  });
});

describe("seedSceneCriteria", () => {
  it("fills the window and the state", () => {
    const seeded = seedSceneCriteria(model(), {
      ...defaults,
      scene_state: ["wanted"],
    });
    expect(criterionValuesOf(seeded, "released")).toEqual(["released"]);
    expect(criterionValuesOf(seeded, "scene_state")).toEqual(["wanted"]);
    // The stored-rows scope is no one's setting: it rides in the model only
    // when a read implies it.
    expect(cachedOnlyOf(seeded)).toBe(false);
  });

  it("writes no window when the settings include pre-orders", () => {
    const seeded = seedSceneCriteria(model(), {
      ...defaults,
      released: [],
    });
    // Both ends is the absence of the criterion, as every list encodes it.
    expect(criterionValuesOf(seeded, "released")).toBeUndefined();
  });

  it("seeds the missing half by default, and both when showing owned", () => {
    expect(
      criterionValuesOf(seedSceneCriteria(model(), defaults), "library")
    ).toEqual(["missing"]);
    const both = seedSceneCriteria(model(), {
      ...defaults,
      library: [],
    });
    expect(criterionValuesOf(both, "library")).toBeUndefined();
  });

  it("leaves the state out when the defaults have none", () => {
    const empty = { ...defaults, scene_state: [] };
    const seeded = seedSceneCriteria(model(), empty);
    expect(criterionValuesOf(seeded, "scene_state")).toBeUndefined();
    expect(readSceneCriteria(seeded, empty, true).sceneState).toBeNull();
  });

  it("fills only what the list does not name", () => {
    const existing = setReleasedValues(model(), ["released"]);
    const seeded = seedSceneCriteria(existing, {
      ...defaults,
      released: [],
    });
    // The list's own window is kept, even against the settings' both ends.
    expect(criterionValuesOf(seeded, "released")).toEqual(["released"]);
    expect(criterionValuesOf(seeded, "scene_state")).toEqual(["normal"]);
  });
});

describe("readSceneCriteria", () => {
  it("answers from the defaults for a list that names nothing", () => {
    const read = readSceneCriteria(model(), defaults, false);
    expect(read.includeUpcoming).toBe(false);
    expect(read.sceneState).toBe("normal");
    expect(read.cacheOnly).toBe(false);
    expect(read.includeOwned).toBe(false);
  });

  it("reads the saved library answer for a fresh list", () => {
    const read = readSceneCriteria(
      model(),
      { ...defaults, library: [] },
      false
    );
    expect(read.includeOwned).toBe(true);
  });

  it("reads an absent entry as the widest answer once seeded", () => {
    // The list the reader cleared: no window, no state, no cache criterion.
    const read = readSceneCriteria(model(), defaults, true);
    expect(read.includeUpcoming).toBe(true);
    expect(read.sceneState).toBeNull();
    expect(read.cacheOnly).toBe(false);
  });

  it("reads the list's own values", () => {
    let seeded = setReleasedValues(model(), ["released"]);
    seeded = setSceneStateValues(seeded, ["hidden"]);
    const read = readSceneCriteria(seeded, defaults, true);
    expect(read.includeUpcoming).toBe(false);
    expect(read.sceneState).toBe("hidden");
    expect(read.cacheOnly).toBe(false);
  });
});
