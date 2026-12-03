import { describe, expect, it } from "vitest";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  cachedOnlyOf,
  setReleasedValues,
  setSceneStateValues,
} from "@/ui/scene-filter/criteria";
import { criteriaValuesOf, filterFromPage } from "@/ui/scene-filter/host";
import {
  criteriaSeeded,
  readSceneCriteria,
  seedSceneCriteria,
} from "@/ui/scene-filter/scene-criteria";

const defaults = {
  includeUpcoming: false,
  sceneState: "normal" as const,
  cacheOnly: true,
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
