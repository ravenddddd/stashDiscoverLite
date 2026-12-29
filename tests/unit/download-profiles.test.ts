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
  resolveDownloadProfile,
  storedDownloadProfiles,
} from "@/config/download-profiles";

const SOURCE = "https://javstash.org/graphql";

function settings(profiles: unknown[]): Record<string, unknown> {
  return {
    downloaderType: "qbittorrent",
    downloadProfiles: JSON.stringify(profiles),
  };
}

describe("download profiles", () => {
  it("puts an empty built-in default first, pushing only", () => {
    const list = downloadProfiles(settings([]));
    expect(list[0]?.id).toBe(BUILTIN_ID);
    expect(list[0]?.pathFrom).toBe("");
    expect(list[0]?.pathTo).toBe("");
    // No mapping, so it cannot import until one is configured and tested.
    expect(list[0]?.downloadOnly).toBe(true);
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

  it("lets a session's downloader override the settings' one", () => {
    const map = {
      downloaderType: "transmission",
      downloadProfiles: JSON.stringify([
        { id: "qb", name: "QB", provider: "qbittorrent", sources: [SOURCE] },
        { id: "tr", name: "TR", provider: "transmission", sources: [SOURCE] },
      ]),
    };
    // The dialog switches its downloader for this session; its policy list
    // and the source's picked policy must follow the switch.
    expect(
      downloadProfiles(map, "qbittorrent").map((profile) => profile.id)
    ).toEqual([BUILTIN_ID, "qb"]);
    expect(
      resolveDownloadProfile(map, SOURCE, undefined, "qbittorrent").profile?.id
    ).toBe("qb");
    expect(downloadProfiles(map, "")).toEqual([]);
  });

  it("round-trips a record with its provider", () => {
    const map = settings([
      { id: "qb", name: "QB", provider: "qbittorrent", sources: [SOURCE] },
    ]);
    const stored = storedDownloadProfiles(map);
    expect(profileRecord(stored[0]!)).toMatchObject({
      id: "qb",
      provider: "qbittorrent",
      downloadOnly: true,
    });
  });

  it("keeps a record's path probe switch", () => {
    const map = settings([
      { id: "p", name: "P", provider: "qbittorrent", probe: false },
    ]);
    const stored = storedDownloadProfiles(map)[0]!;
    expect(stored.probe).toBe(false);
    expect(profileRecord(stored).probe).toBe(false);
    expect(
      storedDownloadProfiles(
        settings([{ id: "q", name: "Q", provider: "qbittorrent" }])
      )[0]?.probe
    ).toBe(true);
  });

  it("reads the mode from an old record's mapping", () => {
    // Records written before the switch imported only when they carried a
    // mapping; an empty or half-set pair was the old push-only state.
    const map = settings([
      {
        id: "mapped",
        name: "Mapped",
        provider: "qbittorrent",
        pathFrom: "/dl",
        pathTo: "/media",
      },
      { id: "bare", name: "Bare", provider: "qbittorrent" },
      {
        id: "half",
        name: "Half",
        provider: "qbittorrent",
        pathFrom: "/dl",
        pathTo: "",
      },
    ]);
    const list = storedDownloadProfiles(map);
    expect(list.find((item) => item.id === "mapped")?.downloadOnly).toBe(false);
    expect(list.find((item) => item.id === "bare")?.downloadOnly).toBe(true);
    expect(list.find((item) => item.id === "half")?.downloadOnly).toBe(true);
  });

  it("reads an old single group id as a list", () => {
    const list = storedDownloadProfiles(
      settings([
        {
          id: "p",
          name: "P",
          provider: "qbittorrent",
          groupId: "g1",
        },
      ])
    );
    expect(list[0]?.groupIds).toEqual(["g1"]);
  });

  it("lets a stored switch win over the mapping", () => {
    const list = storedDownloadProfiles(
      settings([
        {
          id: "p",
          name: "P",
          provider: "qbittorrent",
          pathFrom: "/dl",
          pathTo: "/media",
          downloadOnly: true,
        },
      ])
    );
    expect(list[0]?.downloadOnly).toBe(true);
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

  it("builds the fallback for the provider the caller asked about", () => {
    // The search panel follows the downloader this session is on, which may
    // differ from the stored setting: the empty default belongs to that one.
    const list = downloadProfiles(settings([]), "transmission");
    expect(list[0]).toMatchObject({
      id: BUILTIN_ID,
      builtin: true,
      provider: "transmission",
    });
  });

  it("has no policy at all without a chosen downloader", () => {
    expect(downloadProfiles({})).toEqual([]);
    expect(builtinProfile({})).toBeNull();
    expect(downloadProfiles({ downloaderType: "deluge" })).toEqual([]);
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
