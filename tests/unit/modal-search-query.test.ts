import { describe, expect, it } from "vitest";
import {
  queryDate,
  searchKindOf,
  searchQueries,
  searchQueryFor,
} from "@/features/modal/search-query";

describe("queryDate", () => {
  it("turns a release date into the torrent's two-digit form", () => {
    expect(queryDate({ release_date: "2026-11-04" })).toBe("26 11 04");
  });

  it("falls back to the production date", () => {
    expect(queryDate({ production_date: "2024-02-29" })).toBe("24 02 29");
  });

  it("ignores anything that is not a date", () => {
    expect(queryDate({ release_date: "soon" })).toBeNull();
    expect(queryDate({})).toBeNull();
    expect(queryDate(null)).toBeNull();
  });
});

describe("searchQueryFor", () => {
  it("uses a code-shaped code first", () => {
    expect(
      searchQueryFor({
        code: "SSIS-001",
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "Jane", gender: "FEMALE" } }],
      })
    ).toEqual({ q: "SSIS-001", kind: "code" });
  });

  it("uses the code even when it does not look like a catalogue number", () => {
    expect(
      searchQueryFor({
        code: "site.example-6097",
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "Jane Doe", gender: "FEMALE" } }],
      })
    ).toEqual({ q: "site.example-6097", kind: "code" });
  });

  it("puts a CJK name in a date query too", () => {
    expect(
      searchQueryFor({
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "北岡果林", gender: "FEMALE" } }],
      })
    ).toEqual({ q: "26 11 04", kind: "date" });
  });

  it("falls back to the title, then to the raw code", () => {
    expect(searchQueryFor({ title: "Title only" })).toEqual({
      q: "Title only",
      kind: "title",
    });
    expect(searchQueryFor({ code: "not-a-code" })).toEqual({
      q: "not-a-code",
      kind: "code",
    });
  });

  it("returns null for a scene with nothing to search", () => {
    expect(searchQueryFor({})).toBeNull();
    expect(searchQueryFor(null)).toBeNull();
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

  it("skips duplicates and missing fields", () => {
    expect(searchQueries({ code: "A title", title: "A title" })).toEqual([
      { q: "A title", kind: "code" },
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
