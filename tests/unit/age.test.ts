/**
 * "2 h ago", the plugin's one relative-time sentence.
 *
 * The Discover header, the settings page's last-sync line and the status note
 * beside every list all read this; the header wraps it in its own verb
 * (`dp.shell.updated`) rather than keeping a second formatter.
 */
import { afterEach, describe, expect, it } from "vitest";
import { ageText } from "@/lib/age";
import { setLocale, t } from "@/lib/i18n";

afterEach(() => {
  setLocale("");
});

describe("ageText", () => {
  it("counts up in the unit that reads best", () => {
    expect(ageText(30_000)).toBe("just now");
    expect(ageText(5 * 60_000)).toBe("5 min ago");
    expect(ageText(3 * 3_600_000)).toBe("3 h ago");
    // Past a day the unit is the day, not "25 h".
    expect(ageText(30 * 3_600_000)).toBe("1 d ago");
  });

  it("floors, so an age is never overstated", () => {
    // 2h35 is "2 h ago", not 3.
    expect(ageText((2 * 60 + 35) * 60_000)).toBe("2 h ago");
    // And a half minute is still "just now".
    expect(ageText(29_000)).toBe("just now");
  });

  it("says never for a value it cannot read", () => {
    expect(ageText(null)).toBe("never");
    expect(ageText(undefined)).toBe("never");
    expect(ageText(Number.NaN)).toBe("never");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(ageText(5 * 60_000)).toBe("5 分钟前");
  });

  it("carries the header's verb without a second formatter", () => {
    expect(t("dp.shell.updated", { age: ageText(3 * 3_600_000) })).toBe(
      "updated 3 h ago"
    );
  });
});
