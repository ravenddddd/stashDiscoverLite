import { describe, expect, it } from "vitest";
import {
  queryDate,
  searchKindOf,
  searchQueries,
} from "@/features/dialog/search/query";

describe("queryDate", () => {
  it("turns a release date into the torrent's two-digit form", () => {
    expect(queryDate({ release_date: "2026-11-04" })).toBe("26 11 04");
  });

  it("never reads the production date", () => {
    const scene = { release_date: "", production_date: "2024-02-29" };
    expect(queryDate(scene)).toBeNull();
  });

  it("ignores anything that is not a date", () => {
    expect(queryDate({ release_date: "soon" })).toBeNull();
    expect(queryDate({})).toBeNull();
    expect(queryDate(null)).toBeNull();
  });
});

describe("searchQueries", () => {
  it("lists the code, the date query and the title", () => {
    expect(
      searchQueries({
        code: "SSIS-001",
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "Jane Doe", gender: "FEMALE" } }],
      })
    ).toEqual([
      { q: "SSIS-001", kind: "code" },
      { q: "26 11 04", kind: "date" },
      { q: "A title", kind: "title" },
    ]);
  });

  it("keeps each field's query and skips missing fields", () => {
    expect(searchQueries({ code: "A title", title: "A title" })).toEqual([
      { q: "A title", kind: "code" },
      { q: "A title", kind: "title" },
    ]);
    expect(searchQueries({})).toEqual([]);
    expect(searchQueries(null)).toEqual([]);
  });
});

describe("searchKindOf", () => {
  const candidates = [
    { q: "SSIS-001", kind: "code" as const },
    { q: "A title", kind: "title" as const },
  ];

  it("recognises a query it built", () => {
    expect(searchKindOf(candidates, "A title")).toBe("title");
  });

  it("returns an empty kind for an edited query", () => {
    expect(searchKindOf(candidates, "something else")).toBe("");
  });
});
