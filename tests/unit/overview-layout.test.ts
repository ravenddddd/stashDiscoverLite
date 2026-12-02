// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  DEFAULT_OVERVIEW,
  MAX_ROWS,
  MIN_ROWS,
  moveOverviewEntry,
  overviewDataKeys,
  parseOverviewLayout,
} from "@/config/overview-layout";

describe("parseOverviewLayout", () => {
  it("falls back to the default layout for anything that is not a list", () => {
    for (const raw of [undefined, null, "", "not json", "{}", 42, "null"]) {
      expect(parseOverviewLayout(raw)).toEqual(DEFAULT_OVERVIEW);
    }
  });

  it("keeps the reader's order and clamps the row count", () => {
    const layout = parseOverviewLayout(
      JSON.stringify([
        { type: "performer.costars", rows: 9 },
        { type: "scene.latest", rows: 0 },
        { type: "scene.trending", rows: "2" },
        { type: "performer.trending", rows: "wide" },
      ])
    );
    expect(layout).toEqual([
      { type: "performer.costars", rows: MAX_ROWS },
      { type: "scene.latest", rows: MIN_ROWS },
      { type: "scene.trending", rows: 2 },
      { type: "performer.trending", rows: MIN_ROWS },
    ]);
  });

  it("drops a type it does not know, and a repeat of one it kept", () => {
    const layout = parseOverviewLayout([
      { type: "scene.latest" },
      { type: "scene.latest", rows: 3 },
      { type: "scene.hot-new", rows: 2 },
    ]);
    expect(layout).toEqual([{ type: "scene.latest", rows: 1 }]);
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
      overviewDataKeys(JSON.stringify([{ type: "scene.trending", rows: 1 }]))
    ).toEqual(["trending"]);
    expect(
      overviewDataKeys(
        JSON.stringify([
          { type: "performer.costars", rows: 1 },
          { type: "scene.latest", rows: 1 },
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
});
