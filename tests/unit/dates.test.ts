import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  localDateStr,
  pad,
  previewCutoffDate,
  recentCutoffDate,
} from "../../src/lib/dates";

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

describe("previewCutoffDate", () => {
  it("treats zero and missing as unlimited", () => {
    expect(previewCutoffDate(0)).toBeNull();
    expect(previewCutoffDate(null)).toBeNull();
    expect(previewCutoffDate(undefined)).toBeNull();
  });

  it("hides every future scene for -1", () => {
    expect(previewCutoffDate(-1)).toBe("2026-11-05");
  });

  it("counts forward whole days", () => {
    expect(previewCutoffDate(7)).toBe("2026-11-12");
  });
});
