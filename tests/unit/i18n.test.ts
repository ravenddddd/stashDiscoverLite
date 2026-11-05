import { afterEach, describe, expect, it } from "vitest";
import { getLocale, isZh, setLocale, tc } from "../../src/lib/i18n";

afterEach(() => setLocale(""));

describe("locale selection", () => {
  it("starts in English, before Stash has reported anything", () => {
    expect(getLocale()).toBe("");
    expect(isZh()).toBe(false);
    expect(tc("中文", "English")).toBe("English");
  });

  it("treats any zh region as Chinese", () => {
    for (const locale of ["zh", "zh-CN", "zh-Hans", "zh-TW", "zh-Hant"]) {
      setLocale(locale);
      expect(isZh(), locale).toBe(true);
      expect(tc("中文", "English"), locale).toBe("中文");
    }
  });

  it("treats other languages as English", () => {
    for (const locale of ["en", "en-US", "ja-JP", "de"]) {
      setLocale(locale);
      expect(isZh(), locale).toBe(false);
      expect(tc("中文", "English"), locale).toBe("English");
    }
  });

  it("matches zh only as a prefix, not anywhere in the tag", () => {
    setLocale("en-zh");
    expect(isZh()).toBe(false);
  });
});
