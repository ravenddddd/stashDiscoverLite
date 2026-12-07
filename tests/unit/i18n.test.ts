import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntlMessageFormat } from "intl-messageformat";
import enCatalog from "../../src/messages/en-GB.jsonc";
import jaCatalog from "../../src/messages/ja-JP.jsonc";
import zhCNCatalog from "../../src/messages/zh-CN.jsonc";
import zhTWCatalog from "../../src/messages/zh-TW.jsonc";
import {
  getLocale,
  type IntlLibraryLike,
  resolveLocale,
  setIntlLibrary,
  setLocale,
  setNativeFormatter,
  t,
  tn,
  unitWord,
} from "@/lib/i18n";

/**
 * Stash supplies react-intl through `PluginApi`; it is deliberately not a
 * project dependency. The parser underneath react-intl is
 * `intl-messageformat`, so the stand-in below follows the same fallback rule:
 * the catalog message, then `defaultMessage`, and the plain text when
 * formatting throws.
 */
function stashIntl(): IntlLibraryLike {
  return {
    createIntl({ locale, messages }) {
      return {
        formatMessage({ id, defaultMessage }, values) {
          const text = messages[id] ?? defaultMessage ?? id;
          try {
            const formatted = new IntlMessageFormat(text, locale).format(
              values ?? {}
            );
            return typeof formatted === "string" ? formatted : text;
          } catch {
            return text;
          }
        },
      };
    },
  };
}

beforeEach(() => {
  setIntlLibrary(stashIntl());
});

afterEach(() => {
  setLocale("");
  setNativeFormatter(null);
  setIntlLibrary(null);
});

describe("locale selection", () => {
  it("starts in English, before Stash has reported anything", () => {
    expect(getLocale()).toBe("");
    expect(t("error.timeout")).toBe("Timed out");
  });
});

describe("resolveLocale", () => {
  it("maps Stash's three translated locale codes", () => {
    expect(resolveLocale("zh-CN")).toBe("zh-CN");
    expect(resolveLocale("zh-TW")).toBe("zh-TW");
    expect(resolveLocale("ja-JP")).toBe("ja-JP");
  });

  it("reads English for the rest of Stash's languages", () => {
    expect(resolveLocale("en-GB")).toBe("en-GB");
    expect(resolveLocale("en-US")).toBe("en-GB");
    expect(resolveLocale("de-DE")).toBe("en-GB");
    expect(resolveLocale("")).toBe("en-GB");
    expect(resolveLocale(null)).toBe("en-GB");
  });
});

describe("formatting", () => {
  it("formats through the library when one is installed", () => {
    setIntlLibrary({
      createIntl: () => ({ formatMessage: () => "formatted" }),
    });
    expect(t("error.timeout")).toBe("formatted");
  });

  it("falls back to plain substitution without a library", () => {
    setIntlLibrary(null);
    expect(t("error.timeout", undefined, "ja-JP")).toBe("タイムアウトしました");
    expect(
      t("sdl.dialog.search.query.loading", {
        provider: "Jackett",
        query: "abc",
      })
    ).toBe("Searching via Jackett: abc");
  });

  it("names a unit the way the locale counts it", () => {
    expect(unitWord(1, "day")).toBe("day");
    expect(unitWord(30, "day")).toBe("days");
    const previous = getLocale();
    setLocale("zh-CN");
    expect(unitWord(30, "day")).toBe("天");
    setLocale(previous);
  });

  it("parses every catalog message", () => {
    // Each catalog is ICU text; a stray quote or brace would only surface on
    // the screen that asked for that key.
    const catalogs: Record<string, Record<string, string>> = {
      "en-GB": enCatalog,
      "zh-CN": zhCNCatalog,
      "zh-TW": zhTWCatalog,
      "ja-JP": jaCatalog,
    };
    for (const [locale, messages] of Object.entries(catalogs)) {
      const errors: string[] = [];
      for (const [id, text] of Object.entries(messages)) {
        const names = [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(
          (match) => match[1]
        );
        const values = Object.fromEntries(
          names.map((name) => [name, 1] as const)
        );
        try {
          new IntlMessageFormat(text, locale).format(values);
        } catch (error) {
          errors.push(`${id}: ${(error as Error)?.message ?? error}`);
        }
      }
      expect(errors, locale).toEqual([]);
    }
  });
});

describe("t", () => {
  it("reads the current locale unless one is given", () => {
    expect(t("error.timeout", undefined, "ja-JP")).toBe("タイムアウトしました");
    expect(t("error.timeout", undefined, "zh-TW")).toBe("請求逾時");
    expect(t("error.timeout", undefined, "zh-CN")).toBe("请求超时");

    setLocale("ja-JP");
    expect(t("error.timeout")).toBe("タイムアウトしました");
  });

  it("returns the key when no catalog has it", () => {
    expect(t("nothing.here")).toBe("nothing.here");
  });

  it("leaves a placeholder visible when its value is missing", () => {
    setLocale("en-GB");
    expect(
      t("sdl.dialog.search.query.loading", {
        provider: "Jackett",
        query: "abc",
      })
    ).toBe("Searching via Jackett: abc");
    expect(t("sdl.dialog.search.query.loading", {})).toBe(
      "Searching via {provider}: {query}"
    );
  });
});

describe("catalogs", () => {
  const catalogs: Record<string, Record<string, string>> = {
    "en-GB": enCatalog,
    "zh-CN": zhCNCatalog,
    "zh-TW": zhTWCatalog,
    "ja-JP": jaCatalog,
  };

  it("has a non-empty string for every key", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(typeof value, `${locale}:${key}`).toBe("string");
        expect(value.trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });

  it("has every English key in every translation", () => {
    // The fallback chain is the safety net; a hole in the repo is a mistake.
    const englishKeys = Object.keys(enCatalog);
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const missing = englishKeys.filter((key) => !(key in catalog));
      expect(missing, locale).toEqual([]);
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

describe("tn", () => {
  it("shows the id when Stash has no formatter", () => {
    expect(tn("scene_code")).toBe("scene_code");
    expect(tn("age_on_date", { age: 27 })).toBe("age_on_date");
  });

  it("asks Stash for the native id", () => {
    const calls: unknown[] = [];
    setNativeFormatter((descriptor, values) => {
      calls.push([descriptor, values]);
      return "Studio Code";
    });
    expect(tn("scene_code")).toBe("Studio Code");
    expect(calls).toEqual([[{ id: "scene_code" }, undefined]]);
  });

  it("shows the id when the formatter fails", () => {
    setNativeFormatter(() => {
      throw new Error("no intl");
    });
    expect(tn("scene_code")).toBe("scene_code");
  });
});
