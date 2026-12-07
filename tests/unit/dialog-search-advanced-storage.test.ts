import { beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  read: vi.fn(
    async (_force?: boolean): Promise<Record<string, unknown>> => ({})
  ),
  write: vi.fn(async (_patch: Record<string, unknown>): Promise<void> => {}),
  merge: vi.fn(
    async (
      mutate: (current: Record<string, unknown>) => Record<string, unknown>
    ): Promise<void> => {
      const current = await io.read(true);
      return io.write(mutate(current));
    }
  ),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: (force?: boolean) => io.read(force),
  writePluginSettings: (patch: Record<string, unknown>) => io.write(patch),
  writePluginSettingsMerged: (
    mutate: (current: Record<string, unknown>) => Record<string, unknown>
  ) => io.merge(mutate),
}));

import {
  defaultAdvanced,
  type SearchAdvanced,
} from "@/features/dialog/search/advanced/model";
import {
  advancedFor,
  parsePrefs,
  parseSources,
  pruneIndexers,
  readDefaultKind,
  readPrefs,
  readSource,
  saveAdvancedState,
  saveDefaultKind,
  sourceKeyOf,
} from "@/features/dialog/search/advanced/storage";

function advanced(patch: Partial<SearchAdvanced> = {}): SearchAdvanced {
  return { ...defaultAdvanced(), ...patch };
}

beforeEach(() => {
  io.read.mockReset();
  io.read.mockImplementation(async () => ({}));
  io.write.mockReset();
  io.write.mockImplementation(async () => {});
  io.merge.mockReset();
  io.merge.mockImplementation(
    async (
      mutate: (current: Record<string, unknown>) => Record<string, unknown>
    ) => {
      const current = await io.read(true);
      await io.write(mutate(current));
    }
  );
});

describe("the stored advanced options", () => {
  it("keys a source by its endpoint, without case or trailing slash", () => {
    expect(sourceKeyOf("  HTTPS://JavStash.org/graphql/ ")).toBe(
      "https://javstash.org/graphql"
    );
    expect(sourceKeyOf("")).toBe("");
  });

  it("reads each provider's slice and the source shortcut", () => {
    const sources = parseSources({
      "https://stashdb.org/graphql": {
        providers: {
          jackett: { indexers: ["nyaasi"], categories: ["2000"] },
          prowlarr: { indexers: [2], categories: [2000] },
        },
      },
    });
    expect(sources["https://stashdb.org/graphql"]).toEqual({
      defaultKind: "title",
      providers: {
        jackett: { indexers: ["nyaasi"], categories: ["2000"] },
        prowlarr: { indexers: [], categories: [] },
      },
    });
  });

  it("reads junk as defaults rather than throwing", () => {
    expect(parseSources("{not json")).toEqual({});
    expect(parseSources([])).toEqual({});
    expect(
      parseSources({
        "https://a/graphql": { onlyXxx: "yes", providers: "x" },
      })
    ).toEqual({
      "https://a/graphql": { defaultKind: "title", providers: {} },
    });
  });

  it("defaults the prefs and keeps only known columns", () => {
    expect(parsePrefs({})).toEqual({
      onlyFree: false,
      onlyAlive: false,
      sortKey: "",
      sortDirection: "desc",
      pageSize: 10,
      hiddenColumns: [],
    });
    expect(
      parsePrefs({
        onlyFree: true,
        sortKey: "seeders",
        sortDirection: "asc",
        pageSize: 50,
        hiddenColumns: ["size", "title", "nope"],
      })
    ).toEqual({
      onlyFree: true,
      onlyAlive: false,
      sortKey: "seeders",
      sortDirection: "asc",
      pageSize: 50,
      hiddenColumns: ["size"],
    });
    expect(parsePrefs({ pageSize: 7, sortKey: "nope" }).pageSize).toBe(10);
  });

  it("builds the panel's options from one source and the prefs", () => {
    expect(
      advancedFor(
        {
          defaultKind: "title",
          providers: {
            jackett: { indexers: ["a"], categories: ["2000"] },
            prowlarr: { indexers: ["2"], categories: ["6000"] },
          },
        },
        {
          onlyFree: true,
          onlyAlive: true,
          sortKey: "size",
          sortDirection: "asc",
          pageSize: 20,
          hiddenColumns: [],
        },
        "prowlarr"
      )
    ).toEqual({
      categories: ["6000"],
      indexers: ["2"],
      onlyFree: true,
      onlyAlive: true,
      sortKey: "size",
      sortDirection: "asc",
      pageSize: 20,
    });
  });

  it("reads a stored map and prefs from the settings", () => {
    const settings = {
      searchAdvanced: JSON.stringify({
        "https://stashdb.org/graphql": {
          providers: {
            jackett: { indexers: ["nyaasi"], categories: ["2000"] },
          },
        },
      }),
      searchPrefs: JSON.stringify({ pageSize: 50 }),
    };
    expect(readSource(settings, "HTTPS://StashDB.org/graphql/")).toEqual({
      defaultKind: "title",
      providers: {
        jackett: { indexers: ["nyaasi"], categories: ["2000"] },
      },
    });
    expect(readSource(settings, "https://elsewhere/graphql")).toEqual({
      defaultKind: "title",
      providers: {},
    });
    expect(readPrefs(settings).pageSize).toBe(50);
  });

  it("writes only its own source slice and the prefs", async () => {
    io.read.mockResolvedValue({
      searchAdvanced: JSON.stringify({
        "https://other/graphql": {
          providers: {
            jackett: { indexers: ["keep"], categories: [] },
          },
        },
      }),
      searchPrefs: JSON.stringify({ pageSize: 20, soon: true }),
    });

    await saveAdvancedState(
      "https://stashdb.org/graphql",
      "prowlarr",
      advanced({
        categories: ["6000"],
        indexers: ["2"],
        pageSize: 50,
        sortKey: "seeders",
      }),
      ["size"]
    );

    expect(io.write).toHaveBeenCalledTimes(1);
    const patch = io.write.mock.calls[0]?.[0] as Record<string, string>;
    expect(JSON.parse(patch.searchAdvanced as string)).toEqual({
      "https://other/graphql": {
        defaultKind: "title",
        providers: {
          jackett: { indexers: ["keep"], categories: [] },
        },
      },
      "https://stashdb.org/graphql": {
        defaultKind: "title",
        providers: {
          prowlarr: { indexers: ["2"], categories: ["6000"] },
        },
      },
    });
    expect(JSON.parse(patch.searchPrefs as string)).toEqual({
      onlyFree: false,
      onlyAlive: false,
      sortKey: "seeders",
      sortDirection: "desc",
      pageSize: 50,
      hiddenColumns: ["size"],
      soon: true,
    });
  });

  it("keeps the prefs when the scene has no source", async () => {
    await saveAdvancedState("", "jackett", advanced({ pageSize: 50 }), []);
    const patch = io.write.mock.calls[0]?.[0] as Record<string, string>;
    expect(patch.searchAdvanced).toBeUndefined();
    expect(JSON.parse(patch.searchPrefs as string).pageSize).toBe(50);
  });

  it("reads a source's default kind, falling back to the title", () => {
    const settings = {
      searchAdvanced: JSON.stringify({
        "https://a/graphql": { defaultKind: "code", providers: {} },
        "https://b/graphql": { defaultKind: "nope", providers: {} },
      }),
    };
    expect(readDefaultKind(settings, "https://a/graphql")).toBe("code");
    expect(readDefaultKind(settings, "https://b/graphql")).toBe("title");
    expect(readDefaultKind(settings, "https://elsewhere/graphql")).toBe(
      "title"
    );
  });

  it("writes the default kind without touching the provider slices", async () => {
    io.read.mockResolvedValue({
      searchAdvanced: JSON.stringify({
        "https://a/graphql": {
          defaultKind: "code",
          providers: { jackett: { indexers: ["x"], categories: ["2000"] } },
        },
      }),
    });

    await saveDefaultKind("https://a/graphql", "date");

    expect(io.write).toHaveBeenCalledTimes(1);
    const patch = io.write.mock.calls[0]?.[0] as Record<string, string>;
    expect(JSON.parse(patch.searchAdvanced as string)).toEqual({
      "https://a/graphql": {
        defaultKind: "date",
        providers: {
          jackett: { indexers: ["x"], categories: ["2000"] },
        },
      },
    });
  });

  it("keeps no default for an endpoint-less scene", async () => {
    await saveDefaultKind("", "code");
    expect(io.write).not.toHaveBeenCalled();
  });

  it("prunes ids the provider's site list does not have", () => {
    expect(
      pruneIndexers(
        ["2", "nyaasi", "gone"],
        [{ id: "nyaasi" }, { id: "1337x" }]
      )
    ).toEqual(["nyaasi"]);
  });

  it("keeps the stored order", () => {
    expect(pruneIndexers(["b", "a"], [{ id: "a" }, { id: "b" }])).toEqual([
      "b",
      "a",
    ]);
  });

  it("retries a failed write once", async () => {
    io.write.mockRejectedValueOnce(new Error("busy"));
    await saveAdvancedState("https://a/graphql", "jackett", advanced(), []);
    expect(io.write).toHaveBeenCalledTimes(2);
  });
});
