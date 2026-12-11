/**
 * The stored interface language, as the picker and the i18n override read it.
 */
import { describe, expect, it } from "vitest";
import { uiLocaleOf } from "@/config/ui-locale";

describe("uiLocaleOf", () => {
  it("names a catalog regardless of case", () => {
    expect(uiLocaleOf({ uiLocale: "ZH-cn" })).toBe("zh-CN");
  });

  it("reads an unset or unknown setting as automatic", () => {
    expect(uiLocaleOf({})).toBeNull();
    expect(uiLocaleOf({ uiLocale: "de-DE" })).toBeNull();
    expect(uiLocaleOf(null)).toBeNull();
  });
});
