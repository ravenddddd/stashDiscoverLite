import { afterEach, describe, expect, it } from "vitest";
import enCatalog from "../../src/messages/en.json";
import jaCatalog from "../../src/messages/ja.json";
import zhHansCatalog from "../../src/messages/zh-Hans.json";
import zhHantCatalog from "../../src/messages/zh-Hant.json";
import {
  getLocale,
  isZh,
  localeChain,
  lookupMessage,
  resolveLocale,
  setLocale,
  t,
  tc,
} from "../../src/lib/i18n";

afterEach(() => setLocale(""));

describe("locale selection", () => {
  it("starts in English, before Stash has reported anything", () => {
    expect(getLocale()).toBe("");
    expect(isZh()).toBe(false);
    expect(tc("中文", "English")).toBe("English");
    expect(t("error.timeout")).toBe("Timed out");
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

describe("resolveLocale", () => {
  it("splits Chinese by script, not by region", () => {
    expect(resolveLocale("zh-TW")).toBe("zh-Hant");
    expect(resolveLocale("zh-HK")).toBe("zh-Hant");
    expect(resolveLocale("zh-MO")).toBe("zh-Hant");
    expect(resolveLocale("zh-Hant")).toBe("zh-Hant");
    expect(resolveLocale("zh-CN")).toBe("zh-Hans");
    expect(resolveLocale("zh-SG")).toBe("zh-Hans");
    expect(resolveLocale("zh-Hans")).toBe("zh-Hans");
    expect(resolveLocale("zh")).toBe("zh-Hans");
  });

  it("accepts underscores and case", () => {
    expect(resolveLocale("zh_Hant")).toBe("zh-Hant");
    expect(resolveLocale("JA-jp")).toBe("ja");
  });

  it("falls back to English for anything else", () => {
    expect(resolveLocale("ja-JP")).toBe("ja");
    expect(resolveLocale("en-GB")).toBe("en");
    expect(resolveLocale("de-DE")).toBe("en");
    expect(resolveLocale("")).toBe("en");
    expect(resolveLocale(null)).toBe("en");
  });
});

describe("localeChain", () => {
  it("puts Simplified before English for a Traditional reader", () => {
    expect(localeChain("zh-Hant")).toEqual(["zh-Hant", "zh-Hans", "en"]);
    expect(localeChain("zh-Hans")).toEqual(["zh-Hans", "en"]);
    expect(localeChain("ja")).toEqual(["ja", "en"]);
    expect(localeChain("en")).toEqual(["en"]);
  });
});

describe("t", () => {
  it("reads the current locale unless one is given", () => {
    expect(t("error.timeout", undefined, "ja")).toBe("タイムアウトしました");
    expect(t("error.timeout", undefined, "zh-Hant")).toBe("請求逾時");
    expect(t("error.timeout", undefined, "zh-Hans")).toBe("请求超时");

    setLocale("ja-JP");
    expect(t("error.timeout")).toBe("タイムアウトしました");
  });

  it("returns the key when no catalog has it", () => {
    expect(t("nothing.here")).toBe("nothing.here");
  });
});

describe("lookupMessage", () => {
  const catalogs = {
    en: { "greet.hello": "Hello {name}, {count} times" },
    ja: { "greet.hello": "こんにちは" },
  };

  it("uses the most specific locale first", () => {
    expect(lookupMessage(catalogs, ["ja", "en"], "greet.hello")).toBe(
      "こんにちは"
    );
  });

  it("falls back per key, not per catalog", () => {
    expect(
      lookupMessage(catalogs, ["zh-Hant", "zh-Hans", "en"], "greet.hello", {
        name: "A",
        count: 3,
      })
    ).toBe("Hello A, 3 times");
  });

  it("leaves a placeholder visible when its value is missing", () => {
    expect(lookupMessage(catalogs, ["en"], "greet.hello", { name: "A" })).toBe(
      "Hello A, {count} times"
    );
  });
});

describe("catalogs", () => {
  const catalogs: Record<string, Record<string, string>> = {
    en: enCatalog,
    "zh-Hans": zhHansCatalog,
    "zh-Hant": zhHantCatalog,
    ja: jaCatalog,
  };

  it("has a non-empty string for every key", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(typeof value, `${locale}:${key}`).toBe("string");
        expect(value.trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });

  it("has no key that English does not have", () => {
    // A missing translation may fall back; a key that only exists in one
    // translation is a typo, and would silently never be read.
    const englishKeys = new Set(Object.keys(enCatalog));
    for (const [locale, catalog] of Object.entries(catalogs)) {
      if (locale === "en") continue;
      const orphans = Object.keys(catalog).filter(
        (key) => !englishKeys.has(key)
      );
      expect(orphans, locale).toEqual([]);
    }
  });
});
