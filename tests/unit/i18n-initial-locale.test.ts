// @vitest-environment jsdom
/**
 * The language of the first frame.
 *
 * Stash writes its interface language onto `<html lang>`, and the plugin's own
 * roots (the entity page's state buttons, the injected tab, the nav item) can
 * paint before the Intl bridge runs — it only renders with Stash's App. The
 * module reads the declared language at load, so those roots start in the
 * right language instead of English.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  document.documentElement.lang = "";
});

describe("the locale before the bridge runs", () => {
  it("starts in the language Stash declares on <html>", async () => {
    document.documentElement.lang = "zh-CN";
    vi.resetModules();
    const i18n = await import("@/lib/i18n");
    expect(i18n.getLocale()).toBe("zh-CN");
    expect(i18n.t("sdl.filter.state")).toBe("状态");
  });

  it("reads English when the page declares nothing", async () => {
    document.documentElement.lang = "";
    vi.resetModules();
    const i18n = await import("@/lib/i18n");
    expect(i18n.getLocale()).toBe("");
    expect(i18n.t("sdl.filter.state")).toBe("State");
  });

  it("still lets the bridge take over", async () => {
    document.documentElement.lang = "zh-CN";
    vi.resetModules();
    const i18n = await import("@/lib/i18n");
    i18n.setLocale("ja-JP");
    expect(i18n.t("sdl.filter.state")).toBe("状態");
  });
});
