import { describe, expect, it } from "vitest";
import {
  looksLikeCode,
  queryDate,
  queryPerformer,
  searchKindOf,
  searchQueryAlts,
  searchQueryFor,
} from "@/features/modal/search-query";

describe("looksLikeCode", () => {
  it("accepts catalogue numbers", () => {
    for (const code of [
      "SSIS-001",
      "T28-123",
      "FC2-PPV-1234567",
      "1pondo-123456",
      "051424_001",
    ]) {
      expect(looksLikeCode(code), code).toBe(true);
    }
  });

  it("rejects identifiers that only look like a code", () => {
    for (const value of [
      "",
      "abc",
      "site.example-6097",
      "has space-123",
      "550e8400-e29b-41d4",
      "x".repeat(25),
    ]) {
      expect(looksLikeCode(value), value).toBe(false);
    }
  });
});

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

describe("queryPerformer", () => {
  it("prefers a woman, since torrent names usually carry her", () => {
    const scene = {
      performers: [
        { performer: { name: "John Doe", gender: "MALE" } },
        { performer: { name: "Jane Doe", gender: "TRANSGENDER_FEMALE" } },
        { performer: { name: "Other Woman", gender: "FEMALE" } },
      ],
    };
    expect(queryPerformer(scene)?.name).toBe("Jane Doe");
  });

  it("falls back to the first performer in an all-male scene", () => {
    const scene = {
      performers: [{ performer: { name: "John Doe", gender: "MALE" } }],
    };
    expect(queryPerformer(scene)?.name).toBe("John Doe");
  });

  it("reads a flat row as well as a nested one", () => {
    expect(queryPerformer({ performers: [{ name: "Flat" }] })?.name).toBe(
      "Flat"
    );
  });

  it("returns null when nobody is named", () => {
    expect(
      queryPerformer({ performers: [null, { performer: {} }] })
    ).toBeNull();
    expect(queryPerformer(null)).toBeNull();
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

  it("uses the date and a Latin performer name when the code is unusable", () => {
    expect(
      searchQueryFor({
        code: "site.example-6097",
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "Jane Doe", gender: "FEMALE" } }],
      })
    ).toEqual({ q: "26 11 04 Jane Doe", kind: "date" });
  });

  it("does not put a CJK name in a date query", () => {
    expect(
      searchQueryFor({
        title: "A title",
        release_date: "2026-11-04",
        performers: [{ performer: { name: "北岡果林", gender: "FEMALE" } }],
      })
    ).toEqual({ q: "A title", kind: "title" });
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

describe("searchQueryAlts", () => {
  it("offers the title when the primary query is not the title", () => {
    expect(searchQueryAlts({ code: "SSIS-001", title: "A title" })).toEqual([
      { q: "A title", kind: "title" },
    ]);
  });

  it("offers nothing when the title is already the query", () => {
    expect(searchQueryAlts({ title: "A title" })).toEqual([]);
    expect(searchQueryAlts({})).toEqual([]);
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
