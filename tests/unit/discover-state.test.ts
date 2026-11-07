// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  DP_LOOKBACK_DEFAULT,
  dpPrefs,
  dpRecentDays,
  dpSetPrefs,
  LS_PREFIX,
  lookbackText,
  setPrefsMirror,
  toNum,
} from "@/discover/state";

const prefsKey = `${LS_PREFIX}prefs`;

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  setPrefsMirror(null);
});

afterEach(() => {
  setLocale("");
  setPrefsMirror(null);
});

describe("preferences", () => {
  it("are empty until written", () => {
    expect(dpPrefs()).toEqual({});
  });

  it("round-trip and mirror the raw JSON", () => {
    const mirror = vi.fn();
    setPrefsMirror(mirror);
    expect(dpSetPrefs({ recentDays: 7, notifyPreviewScenes: true })).toBe(true);
    expect(dpPrefs()).toMatchObject({
      recentDays: 7,
      notifyPreviewScenes: true,
    });
    expect(mirror).toHaveBeenCalledWith(localStorage.getItem(prefsKey));
  });

  it("merge instead of replacing", () => {
    dpSetPrefs({ recentDays: 5 });
    dpSetPrefs({ perPage: 40 });
    expect(dpPrefs()).toMatchObject({ recentDays: 5, perPage: 40 });
  });

  it("report a failed write instead of pretending", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    expect(dpSetPrefs({ recentDays: 3 })).toBe(false);
    setItem.mockRestore();
    warn.mockRestore();
  });
});

describe("numbers", () => {
  it("parses and falls back", () => {
    expect(toNum("12", 2)).toBe(12);
    expect(toNum("x", 2)).toBe(2);
    expect(toNum(null, 2)).toBe(2);
  });

  it("defaults the lookback window and rejects negatives", () => {
    dpSetPrefs({ recentDays: -1 });
    expect(dpRecentDays()).toBe(DP_LOOKBACK_DEFAULT);
    dpSetPrefs({ recentDays: 0 });
    expect(dpRecentDays()).toBe(0);
  });
});

describe("lookbackText", () => {
  it("names the window, or its absence", () => {
    expect(lookbackText(30)).toBe("lookback 30d");
    expect(lookbackText(0)).toBe("lookback: unlimited");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(lookbackText(30)).toBe("回看 30 天");
  });
});
