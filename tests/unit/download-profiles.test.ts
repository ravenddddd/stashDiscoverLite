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
    downloadProfiles: JSON.stringify(profiles),
  };
}

describe("download profiles", () => {
  it("puts an empty built-in default first", () => {
    const list = downloadProfiles(settings([]));
    expect(list[0]?.id).toBe(BUILTIN_ID);
    expect(list[0]?.pathFrom).toBe("");
    expect(list[0]?.pathTo).toBe("");
  });

  it("lets a stored default keep its edits", () => {
    const list = downloadProfiles(
      settings([
        {
          id: BUILTIN_ID,
          name: "Default",
          provider: "qbittorrent",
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
    expect(resolveDownloadProfile(settings([]), SOURCE).profile?.pathFrom).toBe(
      ""
    );
  });

  it("keeps the two downloaders' policies apart", () => {
    const map = {
      downloaderType: "transmission",
      downloadProfiles: JSON.stringify([
        { id: "qb", name: "QB", provider: "qbittorrent", sources: [SOURCE] },
        { id: "tr", name: "TR", provider: "transmission", sources: [SOURCE] },
      ]),
    };
    const list = downloadProfiles(map);
    expect(list.map((profile) => profile.id)).toEqual([BUILTIN_ID, "tr"]);
    expect(list[0]?.pathFrom).toBe("");
    expect(resolveDownloadProfile(map, SOURCE).profile?.id).toBe("tr");
    expect(
      resolveDownloadProfile({ ...map, downloaderType: "qbittorrent" }, SOURCE)
        .profile?.id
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
      {
        id: "hentai",
        name: "Hentai",
        provider: "qbittorrent",
        sources: [SOURCE.toUpperCase()],
      },
    ]);
    expect(resolveDownloadProfile(map, SOURCE).profile?.id).toBe("hentai");
    expect(
      resolveDownloadProfile(map, "https://stashdb.org/graphql").profile?.id
    ).toBe(BUILTIN_ID);
  });

  it("lets an explicit pick win, including the default", () => {
    const map = settings([
      {
        id: "hentai",
        name: "Hentai",
        provider: "qbittorrent",
        sources: [SOURCE],
      },
      { id: "four-k", name: "4K", provider: "qbittorrent" },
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
    const map = settings([
      { name: "Minimal", provider: "qbittorrent" },
      { id: "no-name" },
      "junk",
      { id: "unknown", name: "Unknown", provider: "deluge" },
    ]);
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
    expect(list.some((profile) => profile.id === "unknown")).toBe(false);
  });

  it("has no policy at all without a chosen downloader", () => {
    expect(downloadProfiles({})).toEqual([]);
    expect(builtinProfile({})).toBeNull();
    expect(downloadProfiles({ downloaderType: "deluge" })).toEqual([]);
  });

  it("splits the qB tag text and trims blanks", () => {
    expect(
      profileTags({ ...builtinProfile(settings([]))!, tags: "sdl, hentai , " })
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
