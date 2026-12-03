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
import { settingNumberValue } from "@/config/settings-registry";
import { integrationsOf } from "@/config/integrations";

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

describe("settingNumberValue", () => {
  it("clamps a value the way every reader of the setting does", () => {
    expect(settingNumberValue("imageCacheMb", 0)).toBe(512);
    expect(settingNumberValue("imageCacheMb", 4)).toBe(16);
    expect(settingNumberValue("imageCacheMb", "64")).toBe(64);
    expect(settingNumberValue("imageCacheMb", "")).toBe(512);
    expect(settingNumberValue("imageCacheMb", "nope")).toBe(512);
    expect(settingNumberValue("recentDays", 0)).toBe(30);
    expect(settingNumberValue("recentDays", null)).toBe(30);
  });
});

describe("integrationsOf", () => {
  it("turns an integration on when it was configured, for installs that predate the switch", () => {
    expect(
      integrationsOf({ jackettUrl: "http://h", jackettApiKey: "k" })
    ).toEqual({ indexer: true, downloader: false });
  });

  it("reads the indexer type and the new switch", () => {
    expect(
      integrationsOf({
        indexerType: "prowlarr",
        prowlarrUrl: "http://p",
        prowlarrApiKey: "k",
        indexerEnabled: false,
      })
    ).toEqual({ indexer: false, downloader: false });
    expect(
      integrationsOf({
        indexerType: "prowlarr",
        prowlarrUrl: "http://p",
        prowlarrApiKey: "k",
      })
    ).toEqual({ indexer: true, downloader: false });
    // Prowlarr and a generic Torznab endpoint may be keyless; Jackett may not.
    expect(
      integrationsOf({ indexerType: "prowlarr", prowlarrUrl: "http://p" })
    ).toEqual({ indexer: true, downloader: false });
    expect(
      integrationsOf({ indexerType: "torznab", torznabUrl: "http://t" })
    ).toEqual({ indexer: true, downloader: false });
    expect(
      integrationsOf({ indexerType: "jackett", jackettUrl: "http://j" })
    ).toEqual({ indexer: false, downloader: false });
    // A provider this build does not know stays off; the backend refuses it.
    expect(
      integrationsOf({ indexerType: "nzbget", nzbgetUrl: "http://n" })
    ).toEqual({ indexer: false, downloader: false });
  });

  it("reads the downloader type's own URL", () => {
    expect(
      integrationsOf({
        downloaderType: "transmission",
        transmissionUrl: "http://t:9091",
      })
    ).toEqual({ indexer: false, downloader: true });
    expect(
      integrationsOf({
        downloaderType: "transmission",
        qbittorrentUrl: "http://qb:8080",
      })
    ).toEqual({ indexer: false, downloader: false });
  });

  it("lets an explicit switch win", () => {
    expect(
      integrationsOf({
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
    expect(integrationsOf(null)).toEqual({
      indexer: false,
      downloader: false,
    });
  });
});
