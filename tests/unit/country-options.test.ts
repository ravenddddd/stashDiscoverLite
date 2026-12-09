import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countryName, getCountries } from "@/lib/country-options";
import { setLocale } from "@/lib/i18n";

beforeEach(() => {
  setLocale("en-GB");
});

afterEach(() => {
  setLocale("");
});

describe("country options", () => {
  it("names a single code in the reader's language", () => {
    expect(countryName("US")).toBe("United States");
    expect(countryName("us")).toBe("United States");
    expect(countryName("XK")).toBe("Kosovo");
  });

  it("offers the country codes Stash shows", () => {
    const options = getCountries();
    const codes = options.map((option) => option.value);
    expect(codes).toContain("US");
    expect(codes).toContain("CN");
    expect(codes).toContain("JP");
    expect(codes).toContain("XK");
    // Region codes Intl can name but that are not countries.
    expect(codes).not.toContain("EU");
    expect(codes).not.toContain("UN");
    expect(codes).not.toContain("QO");
    expect(codes).not.toContain("ZZ");
    expect(codes).not.toContain("XA");
    expect(codes).not.toContain("XB");
    expect(options.length).toBeGreaterThanOrEqual(240);
  });

  it("has one option per code, two letters each, sorted by label", () => {
    const options = getCountries();
    const codes = options.map((option) => option.value);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{2}$/);
    const labels = options.map((option) => option.label);
    expect([...labels].sort((a, b) => a.localeCompare(b))).toEqual(labels);
  });

  it("reuses the list until the locale changes", () => {
    const first = getCountries();
    expect(getCountries()).toBe(first);
    setLocale("zh-CN");
    expect(getCountries()).not.toBe(first);
  });
});
