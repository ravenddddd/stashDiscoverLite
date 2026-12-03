// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  dpPrefs,
  dpSetPrefs,
  LS_PREFIX,
  lookbackText,
  toNum,
} from "@/features/discover/state";

beforeEach(() => {
  localStorage.clear();
  setLocale("");
});

afterEach(() => {
  setLocale("");
});

describe("preferences", () => {
  it("are empty until written", () => {
    expect(dpPrefs()).toEqual({});
  });

  it("stay in memory for this page load", () => {
    expect(dpSetPrefs({ recentDays: 7, notifyPreviewScenes: true })).toBe(true);
    expect(dpPrefs()).toMatchObject({
      recentDays: 7,
      notifyPreviewScenes: true,
    });
    // Nothing is persisted; a reload starts from the defaults.
    expect(localStorage.getItem(`${LS_PREFIX}prefs`)).toBeNull();
  });

  it("merge instead of replacing", () => {
    dpSetPrefs({ recentDays: 5 });
    dpSetPrefs({ perPage: 40 });
    expect(dpPrefs()).toMatchObject({ recentDays: 5, perPage: 40 });
  });
});

describe("numbers", () => {
  it("parses and falls back", () => {
    expect(toNum("12", 2)).toBe(12);
    expect(toNum("x", 2)).toBe(2);
    expect(toNum(null, 2)).toBe(2);
  });
});

describe("lookbackText", () => {
  it("names the range; zero takes the default", () => {
    expect(lookbackText(30)).toBe("last 30d");
    expect(lookbackText(0)).toBe("last 30d");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(lookbackText(30)).toBe("近 30 天");
  });
});
