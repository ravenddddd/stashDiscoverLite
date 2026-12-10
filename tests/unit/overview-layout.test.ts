// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  DEFAULT_OVERVIEW,
  moveOverviewEntry,
  overviewDataKeys,
  overviewTypeEnabled,
  parseOverviewLayout,
} from "@/config/overview-layout";

describe("parseOverviewLayout", () => {
  it("falls back to the default layout for anything that is not a list", () => {
    for (const raw of [undefined, null, "", "not json", "{}", 42, "null"]) {
      expect(parseOverviewLayout(raw)).toEqual(DEFAULT_OVERVIEW);
    }
  });

  it("keeps the reader's order", () => {
    const layout = parseOverviewLayout(
      JSON.stringify([
        { type: "performer.costars" },
        { type: "scene.latest" },
        { type: "scene.trending" },
      ])
    );
    expect(layout).toEqual([
      { type: "performer.costars" },
      { type: "scene.latest" },
      { type: "scene.trending" },
    ]);
  });

  it("drops a type it does not know, and a repeat of one it kept", () => {
    const layout = parseOverviewLayout([
      { type: "scene.latest" },
      { type: "scene.latest" },
      { type: "scene.hot-new" },
    ]);
    expect(layout).toEqual([{ type: "scene.latest" }]);
  });

  it("treats an empty list as the reader's answer, not as a mistake", () => {
    expect(parseOverviewLayout("[]")).toEqual([]);
  });
});

describe("moveOverviewEntry", () => {
  it("moves one entry and leaves the rest in order", () => {
    const list = DEFAULT_OVERVIEW.slice(0, 3);
    expect(moveOverviewEntry(list, 0, 2).map((entry) => entry.type)).toEqual([
      "scene.latest",
      "scene.trending",
      "scene.subscribed",
    ]);
    expect(moveOverviewEntry(list, 2, 0).map((entry) => entry.type)).toEqual([
      "scene.trending",
      "scene.subscribed",
      "scene.latest",
    ]);
  });

  it("ignores an index outside the list", () => {
    const list = DEFAULT_OVERVIEW.slice(0, 2);
    expect(moveOverviewEntry(list, 0, 5)).toEqual(list);
  });
});

describe("overviewDataKeys", () => {
  it("asks only for the datasets the modules on screen read", () => {
    expect(
      overviewDataKeys(JSON.stringify([{ type: "scene.trending" }]))
    ).toEqual(["trending"]);
    expect(
      overviewDataKeys(
        JSON.stringify([
          { type: "performer.costars" },
          { type: "scene.latest" },
        ])
      )
    ).toEqual(["newest", "coStars"]);
  });

  it("asks for everything on the default layout, and nothing on an empty one", () => {
    expect(overviewDataKeys(undefined)).toEqual([
      "subscribed",
      "newest",
      "trending",
      "coStars",
      "hotStars",
      "localStars",
    ]);
    expect(overviewDataKeys("[]")).toEqual([]);
  });

  it("asks nothing for a module whose list is switched off", () => {
    const layout = JSON.stringify([
      { type: "scene.latest" },
      { type: "scene.trending" },
      { type: "performer.recent" },
    ]);
    expect(
      overviewDataKeys(layout, { latestEnabled: false, trendEnabled: false })
    ).toEqual(["localStars"]);
    expect(overviewDataKeys(layout, { latestEnabled: false })).toEqual([
      "trending",
      "localStars",
    ]);
  });
});

describe("overviewTypeEnabled", () => {
  it("follows the two list switches, and leaves the rest on", () => {
    const off = { latestEnabled: false, trendEnabled: false };
    expect(overviewTypeEnabled("scene.latest", off)).toBe(false);
    expect(overviewTypeEnabled("scene.trending", off)).toBe(false);
    for (const type of [
      "scene.subscribed",
      "performer.recent",
      "performer.costars",
      "performer.trending",
    ] as const) {
      expect(overviewTypeEnabled(type, off)).toBe(true);
    }
    expect(overviewTypeEnabled("scene.latest", {})).toBe(true);
  });
});
