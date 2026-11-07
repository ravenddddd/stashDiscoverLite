// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  daysUntilText,
  el,
  itemHaystack,
  letterAvatar,
  relTime,
  sortItems,
} from "@/discover/ui/dom";

beforeEach(() => setLocale(""));
afterEach(() => {
  vi.useRealTimers();
  setLocale("");
});

describe("el", () => {
  it("sets the tag, class and inner HTML", () => {
    const node = el("div", "a b", "<i>x</i>");
    expect(node.tagName).toBe("DIV");
    expect(node.className).toBe("a b");
    expect(node.innerHTML).toBe("<i>x</i>");
  });

  it("leaves both optional parts alone", () => {
    const node = el("span");
    expect(node.className).toBe("");
    expect(node.innerHTML).toBe("");
  });
});

describe("relTime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
  });

  const now = () => Date.parse("2026-11-07T12:00:00Z");

  it("says nothing without a timestamp", () => {
    expect(relTime(0)).toBe("");
    expect(relTime(null)).toBe("");
  });

  it("counts up in the unit that reads best", () => {
    expect(relTime(now() - 30_000)).toBe("updated just now");
    expect(relTime(now() - 5 * 60_000)).toBe("updated 5 min ago");
    expect(relTime(now() - 3 * 3_600_000)).toBe("updated 3 h ago");
    expect(relTime(now() - 2 * 86_400_000)).toBe("updated 2 d ago");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(relTime(now() - 5 * 60_000)).toBe("更新于 5 分钟前");
  });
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

describe("letterAvatar", () => {
  it("returns an svg data URI carrying the initial", () => {
    const uri = letterAvatar("Yua");
    expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(uri)).toContain(">Y</text>");
  });

  it("escapes markup in the initial", () => {
    const uri = letterAvatar("<b>");
    expect(decodeURIComponent(uri)).not.toContain("><b><");
  });

  it("falls back to a question mark", () => {
    expect(decodeURIComponent(letterAvatar(""))).toContain(">?</text>");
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
