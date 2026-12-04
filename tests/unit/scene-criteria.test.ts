import { describe, expect, it } from "vitest";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  cachedOnlyOf,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import { criteriaValuesOf, filterFromPage } from "@/features/filter/host";
import {
  criteriaSeeded,
  readSceneCriteria,
  seedSceneCriteria,
} from "@/features/filter/scene-criteria";

const defaults = {
  includeUpcoming: false,
  sceneState: "normal" as const,
  cacheOnly: true,
  showOwned: false,
};

function model(criteria: string[] = []) {
  return filterFromPage({ criteria }, FilmListFilterOptions);
}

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
  it("fills the window, the state and the cache scope", () => {
    const seeded = seedSceneCriteria(model(), {
      ...defaults,
      sceneState: "wanted",
    });
    expect(criteriaValuesOf(seeded, "released")).toEqual(["released"]);
    expect(criteriaValuesOf(seeded, "scene_state")).toEqual(["wanted"]);
    expect(cachedOnlyOf(seeded)).toBe(true);
  });

  it("writes no window when the settings include pre-orders", () => {
    const seeded = seedSceneCriteria(model(), {
      ...defaults,
      includeUpcoming: true,
    });
    // Both ends is the absence of the criterion, as every list encodes it.
    expect(criteriaValuesOf(seeded, "released")).toBeUndefined();
  });

  it("seeds the missing half by default, and both when showing owned", () => {
    expect(
      criteriaValuesOf(seedSceneCriteria(model(), defaults), "library")
    ).toEqual(["missing"]);
    const both = seedSceneCriteria(model(), {
      ...defaults,
      showOwned: true,
    });
    expect(criteriaValuesOf(both, "library")).toBeUndefined();
  });

  it("leaves the state out when the defaults have none", () => {
    const empty = { ...defaults, sceneState: null };
    const seeded = seedSceneCriteria(model(), empty);
    expect(criteriaValuesOf(seeded, "scene_state")).toBeUndefined();
    expect(readSceneCriteria(seeded, empty, true).sceneState).toBeNull();
  });

  it("can leave the cache scope alone", () => {
    const seeded = seedSceneCriteria(model(), defaults, { cache: false });
    expect(criteriaValuesOf(seeded, "cache")).toBeUndefined();
  });

  it("fills only what the list does not name", () => {
    const existing = setReleasedValues(model(), ["released"]);
    const seeded = seedSceneCriteria(existing, {
      ...defaults,
      includeUpcoming: true,
    });
    // The list's own window is kept, even against the settings' both ends.
    expect(criteriaValuesOf(seeded, "released")).toEqual(["released"]);
    expect(criteriaValuesOf(seeded, "scene_state")).toEqual(["normal"]);
  });
});

describe("readSceneCriteria", () => {
  it("answers from the defaults for a list that names nothing", () => {
    const read = readSceneCriteria(model(), defaults, false);
    expect(read.includeUpcoming).toBe(false);
    expect(read.sceneState).toBe("normal");
    expect(read.cacheOnly).toBe(true);
    expect(read.includeOwned).toBe(false);
  });

  it("reads the saved library answer for a fresh list", () => {
    const read = readSceneCriteria(
      model(),
      { ...defaults, showOwned: true },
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
    seeded = setSceneStateValues(seeded, ["ignored"]);
    const read = readSceneCriteria(seeded, defaults, true);
    expect(read.includeUpcoming).toBe(false);
    expect(read.sceneState).toBe("ignored");
    expect(read.cacheOnly).toBe(false);
  });
});
