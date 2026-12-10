import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { localDateStr, pad, recentCutoffDate, relativeAge } from "@/lib/dates";

/** Fixes "now" to a known local date so the windows are deterministic. */
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 5, 12, 0, 0)); // 2026-11-05, local noon
});

afterEach(() => {
  vi.useRealTimers();
});

describe("localDateStr", () => {
  it("formats a local date, not a UTC one", () => {
    expect(localDateStr(new Date(2026, 0, 2, 23, 30))).toBe("2026-01-02");
    expect(localDateStr(new Date(2026, 11, 31, 0, 30))).toBe("2026-12-31");
  });
});

describe("pad", () => {
  it("pads single digits only", () => {
    expect(pad(0)).toBe("00");
    expect(pad(9)).toBe("09");
    expect(pad(10)).toBe("10");
  });
});

describe("recentCutoffDate", () => {
  it("treats zero, negative and missing as unlimited", () => {
    expect(recentCutoffDate(0)).toBeNull();
    expect(recentCutoffDate(-5)).toBeNull();
  });

  it("counts back whole days", () => {
    expect(recentCutoffDate(30)).toBe("2026-10-06");
    expect(recentCutoffDate(1)).toBe("2026-11-04");
  });
});

describe("relativeAge", () => {
  const now = new Date(2026, 10, 5, 12, 0, 0).getTime();

  it("says minutes, hours and days", () => {
    expect(relativeAge(now - 45 * 60_000)).toBe("45m");
    expect(relativeAge(now - 12 * 3_600_000)).toBe("12h");
    expect(relativeAge(now - 3 * 86_400_000)).toBe("3d");
  });

  it("is empty for a missing or invalid value", () => {
    expect(relativeAge("")).toBe("");
    expect(relativeAge(undefined)).toBe("");
    expect(relativeAge("not a date")).toBe("");
  });

  it("keeps its unit word in the page's language", () => {
    // CLDR's narrow Japanese writes the minute in Latin; Chinese keeps its
    // own word, which is the case this pins.
    setLocale("zh-CN");
    try {
      expect(relativeAge(now - 45 * 60_000)).toBe("45\u5206\u949f");
    } finally {
      setLocale("");
    }
  });
});
