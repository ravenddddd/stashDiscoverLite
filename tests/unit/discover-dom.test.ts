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
    expect(dates(sortItems(items, "date"))).toEqual([
      "2026-03-01",
      "2026-02-01",
      "2026-01-01",
    ]);
  });

  it("sorts the other way", () => {
    expect(dates(sortItems(items, "date-asc"))).toEqual([
      "2026-01-01",
      "2026-02-01",
      "2026-03-01",
    ]);
  });

  it("sorts by title", () => {
    expect(sortItems(items, "title").map((item) => item.scene.title)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("keeps the source order for the trending list", () => {
    expect(sortItems(items, "hot")).toEqual(items);
  });

  it("does not mutate its input", () => {
    const original = items.map((item) => item.scene.release_date);
    sortItems(items, "date-asc");
    expect(items.map((item) => item.scene.release_date)).toEqual(original);
  });
});
