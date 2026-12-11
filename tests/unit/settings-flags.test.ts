// @vitest-environment jsdom
/**
 * What a stored setting means.
 *
 * Two callers used to judge "unset" for themselves — the providers' switch
 * reader and the settings page's — with the same three-line check. That
 * judgement lives in `settingFlag` now, so it is pinned here once.
 */
import { describe, expect, it } from "vitest";
import { settingFlag } from "@/config/plugin-settings";
import {
  settingEnum,
  settingEnumStrict,
  settingNumberClamped,
} from "@/config/settings-registry";
import { providerStateOf } from "@/config/provider-state";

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

describe("settingNumberClamped", () => {
  it("clamps a value the way every reader of the setting does", () => {
    expect(settingNumberClamped("imageCacheMb", 0)).toBe(512);
    expect(settingNumberClamped("imageCacheMb", 4)).toBe(16);
    expect(settingNumberClamped("imageCacheMb", "64")).toBe(64);
    expect(settingNumberClamped("imageCacheMb", "")).toBe(512);
    expect(settingNumberClamped("imageCacheMb", "nope")).toBe(512);
    expect(settingNumberClamped("recentDays", 0)).toBe(30);
    expect(settingNumberClamped("recentDays", null)).toBe(30);
  });
});

describe("providerStateOf", () => {
  it("turns a provider on when it was configured, for installs that predate the switch", () => {
    expect(
      providerStateOf({ jackettUrl: "http://h", jackettApiKey: "k" })
    ).toEqual({ indexer: true, downloader: false });
  });

  it("reads the indexer type and the new switch", () => {
    expect(
      providerStateOf({
        indexerType: "prowlarr",
        prowlarrUrl: "http://p",
        prowlarrApiKey: "k",
        indexerEnabled: false,
      })
    ).toEqual({ indexer: false, downloader: false });
    expect(
      providerStateOf({
        indexerType: "prowlarr",
        prowlarrUrl: "http://p",
        prowlarrApiKey: "k",
      })
    ).toEqual({ indexer: true, downloader: false });
    // Prowlarr and a generic Torznab endpoint may be keyless; Jackett may not.
    expect(
      providerStateOf({ indexerType: "prowlarr", prowlarrUrl: "http://p" })
    ).toEqual({ indexer: true, downloader: false });
    expect(
      providerStateOf({ indexerType: "torznab", torznabUrl: "http://t" })
    ).toEqual({ indexer: true, downloader: false });
    expect(
      providerStateOf({ indexerType: "jackett", jackettUrl: "http://j" })
    ).toEqual({ indexer: false, downloader: false });
    // A provider this build does not know stays off; the backend refuses it.
    expect(
      providerStateOf({ indexerType: "nzbget", nzbgetUrl: "http://n" })
    ).toEqual({ indexer: false, downloader: false });
  });

  it("reads the downloader type's own URL", () => {
    expect(
      providerStateOf({
        downloaderType: "transmission",
        transmissionUrl: "http://t:9091",
      })
    ).toEqual({ indexer: false, downloader: true });
    expect(
      providerStateOf({
        downloaderType: "transmission",
        qbittorrentUrl: "http://qb:8080",
      })
    ).toEqual({ indexer: false, downloader: false });
  });

  it("lets an explicit switch win", () => {
    expect(
      providerStateOf({
        jackettUrl: "http://h",
        jackettApiKey: "k",
        indexerEnabled: false,
        downloaderType: "qbittorrent",
        qbittorrentUrl: "http://q",
        downloaderEnabled: true,
      })
    ).toEqual({ indexer: false, downloader: true });
  });

  it("reads nothing as two off switches", () => {
    expect(providerStateOf(null)).toEqual({
      indexer: false,
      downloader: false,
    });
  });
});

describe("settingEnumStrict", () => {
  it("reads an unset value as the default and an unknown one as an error", () => {
    expect(settingEnumStrict({}, "indexerType")).toBe("jackett");
    expect(
      settingEnumStrict({ indexerType: " Prowlarr " }, "indexerType")
    ).toBe("prowlarr");
    // The lenient reader keeps the settings page usable on a corrupt save.
    expect(settingEnum({ indexerType: "nzbget" }, "indexerType")).toBe(
      "jackett"
    );
    expect(() =>
      settingEnumStrict({ indexerType: "nzbget" }, "indexerType")
    ).toThrow(/unknown indexerType/);
  });
});
