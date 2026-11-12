// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  defaultAdvanced,
  filterResults,
  loadAdvanced,
  saveAdvanced,
  sortResults,
  type SearchAdvanced,
} from "@/features/modal/search-advanced";

afterEach(() => sessionStorage.clear());

function advanced(patch: Partial<SearchAdvanced> = {}): SearchAdvanced {
  return { ...defaultAdvanced(), ...patch };
}

describe("the advanced options", () => {
  it("starts with no filters, Jackett's order and ten per page", () => {
    expect(loadAdvanced()).toEqual({
      categories: [],
      indexers: [],
      onlyFree: false,
      onlyAlive: false,
      onlyXxx: false,
      sortKey: "",
      sortDirection: "desc",
      pageSize: 10,
    });
  });

  it("round-trips through the session", () => {
    const value = advanced({
      categories: ["2000"],
      indexers: ["nyaasi"],
      onlyFree: true,
      onlyAlive: true,
      onlyXxx: true,
      sortKey: "seeders",
      sortDirection: "asc",
      pageSize: 50,
    });
    saveAdvanced(value);
    expect(loadAdvanced()).toEqual(value);
  });

  it("ignores a broken or surprising stored value", () => {
    sessionStorage.setItem("SDR:search:advanced", "{not json");
    expect(loadAdvanced()).toEqual(defaultAdvanced());
    sessionStorage.setItem(
      "SDR:search:advanced",
      JSON.stringify({
        categories: "2000",
        onlyFree: "yes",
        onlyAlive: "yes",
        onlyXxx: "yes",
        pageSize: 7,
      })
    );
    expect(loadAdvanced()).toEqual(defaultAdvanced());
  });
});

describe("filterResults", () => {
  const items = [
    { title: "free", download_volume: 0 },
    { title: "half", download_volume: 0.5 },
    { title: "paid", download_volume: 1 },
  ];

  it("keeps everything by default", () => {
    expect(filterResults(items, advanced())).toEqual(items);
  });

  it("keeps only freeleech rows when asked", () => {
    expect(filterResults(items, advanced({ onlyFree: true }))).toEqual([
      items[0],
    ]);
  });

  it("hides rows known to have no seeders, but keeps unknown counts", () => {
    const seeded = [
      { title: "dead", seeders: 0 },
      { title: "alive", seeders: 12 },
      { title: "unknown" },
    ];
    expect(filterResults(seeded, advanced({ onlyAlive: true }))).toEqual([
      seeded[1],
      seeded[2],
    ]);
  });
});

describe("sortResults", () => {
  const items = [
    { title: "B", size: 20, seeders: 5 },
    { title: "A", size: 30, seeders: 9 },
    { title: "C", size: 10, seeders: 1 },
  ];

  it("keeps Jackett's order when no key is set", () => {
    expect(sortResults(items, advanced())).toEqual(items);
  });

  it("sorts by the release age, unknown dates last", () => {
    const dated = [
      { title: "old", pub_date: "2026-01-01T00:00:00Z" },
      { title: "new", pub_date: "2026-01-03T00:00:00Z" },
      { title: "unknown" },
    ];
    expect(
      sortResults(
        dated,
        advanced({ sortKey: "age", sortDirection: "desc" })
      ).map((item) => item.title)
    ).toEqual(["new", "old", "unknown"]);
  });

  it("sorts by the chosen column and direction", () => {
    expect(
      sortResults(
        items,
        advanced({ sortKey: "seeders", sortDirection: "desc" })
      )
    ).toEqual([items[1], items[0], items[2]]);
    expect(
      sortResults(items, advanced({ sortKey: "title", sortDirection: "asc" }))
    ).toEqual([items[1], items[0], items[2]]);
    expect(
      sortResults(items, advanced({ sortKey: "size", sortDirection: "asc" }))
    ).toEqual([items[2], items[0], items[1]]);
  });
});
