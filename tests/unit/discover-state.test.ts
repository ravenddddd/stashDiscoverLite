// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  capPerActor,
  capPerStudio,
  DP_LOOKBACK_DEFAULT,
  dpPrefs,
  dpRecentDays,
  dpSetPrefs,
  LS_PREFIX,
  lookbackText,
  migratePreviewPref,
  notifyItems,
  notifyNewest,
  notifyPreviewScenes,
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
    dpSetPrefs({ capPerActor: 3 });
    dpSetPrefs({ capPerStudio: 5 });
    expect(dpPrefs()).toMatchObject({ capPerActor: 3, capPerStudio: 5 });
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

  it("clamps the per-actor and per-studio caps at one", () => {
    dpSetPrefs({ capPerActor: 0, capPerStudio: -3 });
    expect(capPerActor()).toBe(1);
    expect(capPerStudio()).toBe(1);
    expect(capPerActor()).toBe(1);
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

describe("the preview rule", () => {
  const group = {
    items: [
      { scene: { release_date: "2020-01-01" } },
      { scene: { release_date: "2999-01-01" } },
    ],
  };

  it("excludes previews by default", () => {
    expect(notifyPreviewScenes()).toBe(false);
    expect(notifyItems(group)).toHaveLength(1);
    expect(notifyNewest(group)).toBe("2020-01-01");
  });

  it("counts them once the switch is on", () => {
    dpSetPrefs({ notifyPreviewScenes: true });
    expect(notifyItems(group)).toHaveLength(2);
    expect(notifyNewest(group)).toBe("2999-01-01");
  });
});

describe("migratePreviewPref", () => {
  it("maps an explicit old 'false' to the new switch", () => {
    localStorage.setItem(
      prefsKey,
      JSON.stringify({ skipPreviewNotify: false, recentDays: 9 })
    );
    migratePreviewPref();
    expect(dpPrefs()).toEqual({ recentDays: 9, notifyPreviewScenes: true });
  });

  it("leaves an old 'true' as the equivalent default", () => {
    localStorage.setItem(prefsKey, JSON.stringify({ skipPreviewNotify: true }));
    migratePreviewPref();
    expect(dpPrefs()).toEqual({});
  });

  it("does nothing without the old key", () => {
    localStorage.setItem(prefsKey, JSON.stringify({ recentDays: 3 }));
    migratePreviewPref();
    expect(dpPrefs()).toEqual({ recentDays: 3 });
  });
});
