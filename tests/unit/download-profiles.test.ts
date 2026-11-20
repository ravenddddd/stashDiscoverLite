/**
 * The download policies as the page reads them: the built-in default first,
 * a source's owner resolved before the default, and a manual pick before both.
 */
import { describe, expect, it } from "vitest";
import {
  BUILTIN_ID,
  builtinProfile,
  downloadProfiles,
  profileRecord,
  profileTags,
  resolveDownloadProfile,
  showChooserFor,
  storedDownloadProfiles,
  withShowChooser,
} from "@/config/download-profiles";

const SOURCE = "https://javstash.org/graphql";

function settings(profiles: unknown[]): Record<string, unknown> {
  return {
    downloaderType: "qbittorrent",
    qbittorrentImportFrom: "/downloads",
    qbittorrentImportTo: "data",
    downloadProfiles: JSON.stringify(profiles),
  };
}

describe("download profiles", () => {
  it("puts the built-in default first, with the old mapping", () => {
    const list = downloadProfiles(settings([]));
    expect(list[0]?.id).toBe(BUILTIN_ID);
    expect(list[0]?.pathFrom).toBe("/downloads");
    expect(list[0]?.pathTo).toBe("data");
  });

  it("lets a stored default keep its edits over the old pair", () => {
    const list = downloadProfiles(
      settings([
        {
          id: BUILTIN_ID,
          name: "Default",
          pathFrom: "/srv/dl",
          pathTo: "/media",
        },
      ])
    );
    expect(list[0]).toMatchObject({
      id: BUILTIN_ID,
      builtin: true,
      pathFrom: "/srv/dl",
      pathTo: "/media",
    });
    expect(resolveDownloadProfile(settings([]), SOURCE).profile.pathFrom).toBe(
      "/downloads"
    );
  });

  it("keeps the two downloaders' policies apart", () => {
    const map = {
      downloaderType: "transmission",
      transmissionImportFrom: "/t-dl",
      transmissionImportTo: "t-data",
      downloadProfiles: JSON.stringify([
        { id: "qb", name: "QB", provider: "qbittorrent", sources: [SOURCE] },
        { id: "tr", name: "TR", provider: "transmission", sources: [SOURCE] },
      ]),
    };
    const list = downloadProfiles(map);
    expect(list.map((profile) => profile.id)).toEqual([BUILTIN_ID, "tr"]);
    expect(list[0]?.pathFrom).toBe("/t-dl");
    expect(resolveDownloadProfile(map, SOURCE).profile.id).toBe("tr");
    expect(
      resolveDownloadProfile({ ...map, downloaderType: "qbittorrent" }, SOURCE)
        .profile.id
    ).toBe("qb");
  });

  it("keeps the chooser switch per downloader", () => {
    const map = {
      ...settings([]),
      downloadShowChooser: JSON.stringify({
        qbittorrent: true,
        transmission: false,
      }),
    };
    expect(showChooserFor(map, "qbittorrent")).toBe(true);
    expect(showChooserFor(map, "transmission")).toBe(false);
    expect(withShowChooser(map, "transmission", true)).toEqual({
      qbittorrent: true,
      transmission: true,
    });
    // A value from before the map was a map applies to both.
    const legacy = { ...settings([]), downloadShowChooser: "false" };
    expect(showChooserFor(legacy, "qbittorrent")).toBe(false);
    expect(showChooserFor(legacy, "transmission")).toBe(false);
  });

  it("round-trips a record with its provider", () => {
    const map = settings([
      { id: "qb", name: "QB", provider: "qbittorrent", sources: [SOURCE] },
    ]);
    const stored = storedDownloadProfiles(map);
    expect(profileRecord(stored[0]!)).toMatchObject({
      id: "qb",
      provider: "qbittorrent",
    });
  });

  it("resolves the source's owner, then the default", () => {
    const map = settings([
      { id: "hentai", name: "Hentai", sources: [SOURCE.toUpperCase()] },
    ]);
    expect(resolveDownloadProfile(map, SOURCE).profile.id).toBe("hentai");
    expect(
      resolveDownloadProfile(map, "https://stashdb.org/graphql").profile.id
    ).toBe(BUILTIN_ID);
  });

  it("lets an explicit pick win, including the default", () => {
    const map = settings([
      { id: "hentai", name: "Hentai", sources: [SOURCE] },
      { id: "four-k", name: "4K" },
    ]);
    expect(resolveDownloadProfile(map, SOURCE, "four-k")).toMatchObject({
      reason: "manual",
      profile: { id: "four-k" },
    });
    expect(resolveDownloadProfile(map, SOURCE, BUILTIN_ID)).toMatchObject({
      reason: "manual",
      profile: { id: BUILTIN_ID },
    });
  });

  it("fills defaults for a minimal record and drops unusable ones", () => {
    const map = settings([{ name: "Minimal" }, { id: "no-name" }, "junk"]);
    const list = downloadProfiles(map);
    const minimal = list.find((profile) => profile.name === "Minimal");
    expect(minimal).toMatchObject({
      startNow: true,
      sequential: false,
      firstLast: false,
      tagIds: [],
      sources: [],
    });
    expect(list.some((profile) => profile.id === "no-name")).toBe(false);
  });

  it("splits the qB tag text and trims blanks", () => {
    expect(
      profileTags({ ...builtinProfile(null), tags: "sdl, hentai , " })
    ).toEqual(["sdl", "hentai"]);
  });

  it("treats unreadable stored JSON as no policies", () => {
    const list = downloadProfiles({
      ...settings([]),
      downloadProfiles: "{not json",
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(BUILTIN_ID);
  });
});
