// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { pageSize, setPageSize, toNum } from "@/features/discover/state";

beforeEach(() => {
  localStorage.clear();
  setLocale("");
});

afterEach(() => {
  setLocale("");
});

describe("the page size", () => {
  it("is Stash's default until the toolbar changes it", () => {
    setPageSize(0);
    expect(pageSize()).toBe(40);
    setPageSize(20);
    expect(pageSize()).toBe(20);
    // Nothing is persisted; a reload starts from the default.
    expect(localStorage.getItem("SDL:dp:prefs")).toBeNull();
  });

  it("ignores a junk value", () => {
    setPageSize(Number.NaN);
    expect(pageSize()).toBe(40);
  });
});

describe("numbers", () => {
  it("parses and falls back", () => {
    expect(toNum("12", 2)).toBe(12);
    expect(toNum("x", 2)).toBe(2);
    expect(toNum(null, 2)).toBe(2);
  });
});
