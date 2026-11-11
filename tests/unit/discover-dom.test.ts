// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  daysUntilText,
  itemHaystack,
  sortItems,
} from "@/features/discover/ui/dom";

beforeEach(() => setLocale(""));
afterEach(() => {
  vi.useRealTimers();
  setLocale("");
});

describe("daysUntilText", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
  });

  it("collapses today and the past to one word", () => {
    expect(daysUntilText("2026-11-07")).toBe("today");
    expect(daysUntilText("2026-11-01")).toBe("today");
  });

  it("counts the days ahead", () => {
    expect(daysUntilText("2026-11-10")).toBe("in 3d");
  });
});

describe("itemHaystack", () => {
  it("matches title, code, studio, performers and tags", () => {
    const haystack = itemHaystack({
      scene: {
        title: "A Title",
        code: "ABC-123",
        studio: { name: "DAHLIA" },
        performers: [{ performer: { name: "Yua" } }],
        tags: [{ name: "Drama" }],
      },
      boxName: "JavStash",
    });
    for (const word of [
      "a title",
      "abc-123",
      "dahlia",
      "yua",
      "drama",
      "javstash",
    ]) {
      expect(haystack).toContain(word);
    }
  });
});

describe("sortItems", () => {
  const items = [
    { scene: { release_date: "2026-01-01", title: "b" } },
    { scene: { release_date: "2026-03-01", title: "a" } },
    { scene: { release_date: "2026-02-01", title: "c" } },
  ];
  const dates = (list: typeof items) =>
    list.map((item) => item.scene.release_date);

  it("defaults to newest first", () => {
    expect(dates(sortItems(items, { key: "date", dir: "desc" }))).toEqual([
      "2026-03-01",
      "2026-02-01",
      "2026-01-01",
    ]);
  });

  it("sorts the other way", () => {
    expect(dates(sortItems(items, { key: "date", dir: "asc" }))).toEqual([
      "2026-01-01",
      "2026-02-01",
      "2026-03-01",
    ]);
  });

  it("sorts by studio code", () => {
    const rows = [
      { scene: { code: "ABC-002" } },
      { scene: { code: "ABC-001" } },
      { scene: { code: "" } },
    ];
    expect(
      sortItems(rows, { key: "code", dir: "asc" }).map(
        (item) => item.scene.code
      )
    ).toEqual(["ABC-001", "ABC-002", ""]);
  });

  it("sorts durations numerically", () => {
    const rows = [
      { scene: { duration: 3600 } },
      { scene: { duration: 600 } },
      { scene: { duration: 1800 } },
    ];
    expect(
      sortItems(rows, { key: "duration", dir: "desc" }).map(
        (item) => item.scene.duration
      )
    ).toEqual([3600, 1800, 600]);
  });

  it("puts unmarked rows last either way", () => {
    const rows = [
      { scene: { title: "a" } },
      { scene: { title: "b" } },
      { scene: { title: "c" } },
    ];
    const marked = (item: { scene?: { title?: string | null } | null }) =>
      ({ a: 100, b: 0, c: 300 })[item.scene?.title ?? ""] ?? 0;
    expect(
      sortItems(rows, { key: "marked", dir: "desc" }, marked).map(
        (item) => item.scene.title
      )
    ).toEqual(["c", "a", "b"]);
    expect(
      sortItems(rows, { key: "marked", dir: "asc" }, marked).map(
        (item) => item.scene.title
      )
    ).toEqual(["a", "c", "b"]);
  });

  it("sorts by title, empty titles last", () => {
    const rows = [
      { scene: { title: "b" } },
      { scene: { title: "" } },
      { scene: { title: "a" } },
    ];
    expect(
      sortItems(rows, { key: "title", dir: "asc" }).map(
        (item) => item.scene.title
      )
    ).toEqual(["a", "b", ""]);
  });

  it("sorts by the tag and performer counts", () => {
    const rows = [
      { scene: { tags: [{ name: "a" }], performers: [] } },
      { scene: { tags: [], performers: [{ performer: { name: "p" } }] } },
      {
        scene: {
          tags: [{ name: "a" }, { name: "b" }],
          performers: [{}, {}],
        },
      },
    ];
    expect(
      sortItems(rows, { key: "tag_count", dir: "desc" }).map(
        (item) => item.scene.tags.length
      )
    ).toEqual([2, 1, 0]);
    expect(
      sortItems(rows, { key: "performer_count", dir: "desc" }).map(
        (item) => item.scene.performers.length
      )
    ).toEqual([2, 1, 0]);
  });

  it("shuffles by the seed, and the same seed holds its order", () => {
    const rows = [
      { endpoint: "e", scene: { id: "a" } },
      { endpoint: "e", scene: { id: "b" } },
      { endpoint: "e", scene: { id: "c" } },
      { endpoint: "e", scene: { id: "d" } },
    ];
    const order = (seed: number) =>
      sortItems(rows, { key: "random", dir: "desc", seed }).map(
        (item) => item.scene.id
      );
    expect(order(11)).toEqual(order(11));
    expect(order(11)).not.toEqual(order(12));
  });

  it("keeps the source order for the trending list", () => {
    expect(sortItems(items, { key: "hot", dir: "desc" })).toEqual(items);
  });

  it("does not mutate its input", () => {
    const original = items.map((item) => item.scene.release_date);
    sortItems(items, { key: "date", dir: "asc" });
    expect(items.map((item) => item.scene.release_date)).toEqual(original);
  });
});
