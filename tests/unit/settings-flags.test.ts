// @vitest-environment jsdom
/**
 * What a stored setting means.
 *
 * Two callers used to judge "unset" for themselves — the integrations' switch
 * reader and the settings page's — with the same three-line check. That
 * judgement lives in `settingFlag` now, so it is pinned here once.
 */
import { describe, expect, it } from "vitest";
import { settingFlag } from "@/config/plugin-settings";
import { integrationsOf } from "@/lib/integrations";

describe("settingFlag", () => {
  it("reads the spellings a setting can be stored as", () => {
    expect(settingFlag(true)).toBe(true);
    expect(settingFlag("true")).toBe(true);
    expect(settingFlag(" 1 ")).toBe(true);
    expect(settingFlag(false)).toBe(false);
    expect(settingFlag("false")).toBe(false);
    expect(settingFlag("0")).toBe(false);
  });

  it("lets the caller's default answer when the value says nothing", () => {
    expect(settingFlag(undefined, true)).toBe(true);
    expect(settingFlag(null, true)).toBe(true);
    expect(settingFlag("", true)).toBe(true);
    // A cleared field is not the same thing as a switch turned off.
    expect(settingFlag("   ", true)).toBe(true);
    expect(settingFlag(undefined)).toBe(false);
  });
});

describe("integrationsOf", () => {
  it("turns an integration on when it was configured, for installs that predate the switch", () => {
    expect(
      integrationsOf({ jackettUrl: "http://h", jackettApiKey: "k" })
    ).toEqual({ jackett: true, downloader: false });
  });

  it("lets an explicit switch win", () => {
    expect(
      integrationsOf({
        jackettUrl: "http://h",
        jackettApiKey: "k",
        jackettEnabled: false,
        downloaderUrl: "http://q",
        downloaderEnabled: true,
      })
    ).toEqual({ jackett: false, downloader: true });
  });

  it("reads nothing as two off switches", () => {
    expect(integrationsOf(null)).toEqual({
      jackett: false,
      downloader: false,
    });
  });
});
