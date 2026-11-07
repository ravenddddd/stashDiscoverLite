import { beforeEach, describe, expect, it, vi } from "vitest";

const catalogPerformer = vi.fn();
const getStashBoxes = vi.fn();
vi.mock("@/api/catalog", () => ({
  catalogPerformer: (...args: unknown[]) => catalogPerformer(...args),
}));
vi.mock("@/config/boxes", () => ({
  getStashBoxes: (...args: unknown[]) => getStashBoxes(...args),
}));

import {
  DP_IGNORE_KEY,
  backfillIgnoredPerformers,
  dpIgnore,
  ignClip,
  ignoreKey,
  ignorePerformer,
  ignoreScene,
  ignoreStore,
  ignoreWrite,
} from "@/stores/ignore";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  dpIgnore.reload();
});

function sceneItem(code: string) {
  return {
    endpoint: "https://stashdb.org/graphql",
    scene: {
      id: `scene-${code}`,
      title: `Title ${code}`,
      code,
      release_date: "2026-10-01",
      studio: { name: "Studio" },
      performers: [
        { performer: { name: "A" } },
        { performer: { name: "B" } },
        { performer: { name: "C" } },
        { performer: { name: "D" } },
        { performer: { name: "E" } },
      ],
      images: [{ url: "https://img/1.jpg" }],
    },
  };
}

describe("ignoreKey", () => {
  it("lowercases both halves and keeps the endpoint's colon", () => {
    expect(ignoreKey("https://StashDB.org/graphql", "ABC")).toBe(
      "https://stashdb.org/graphql:abc"
    );
  });
});

describe("ignoring a scene", () => {
  it("stores a snapshot with the fields the management page shows", () => {
    ignoreScene(sceneItem("ABC-001"));
    const record =
      ignoreStore().scenes["https://stashdb.org/graphql:scene-abc-001"];

    expect(record).toMatchObject({
      title: "Title ABC-001",
      code: "ABC-001",
      date: "2026-10-01",
      studio: "Studio",
      cover: "https://img/1.jpg",
    });
    // Four performer names, no more.
    expect(record?.p).toEqual(["A", "B", "C", "D"]);
  });

  it("does not overwrite an existing record", () => {
    ignoreScene(sceneItem("ABC-001"));
    const first =
      ignoreStore().scenes["https://stashdb.org/graphql:scene-abc-001"];
    ignoreScene({
      ...sceneItem("ABC-001"),
      scene: { ...sceneItem("ABC-001").scene, title: "Changed" },
    });
    const second =
      ignoreStore().scenes["https://stashdb.org/graphql:scene-abc-001"];
    expect(second?.title).toBe(first?.title);
    expect(second?.at).toBe(first?.at);
  });

  it("refuses an item with no endpoint or no id", () => {
    expect(ignoreScene({ scene: { id: "x" } })).toMatchObject({ ok: false });
    expect(
      ignoreScene({ endpoint: "https://x/graphql", scene: {} })
    ).toMatchObject({ ok: false });
  });
});

describe("ignoring a performer", () => {
  it("keeps the alias list and the card's flag/age/gender", () => {
    dpIgnore.ignorePerformer({
      endpoint: "https://stashdb.org/graphql",
      stashId: "UUID-1",
      name: "Test Performer",
      image: "https://img/p.jpg",
      aliases: ["Alias One", "Alias Two"],
      country: "JP",
      birthdate: "1990-01-01",
      gender: "FEMALE",
    });

    expect(
      ignoreStore().performers["https://stashdb.org/graphql:uuid-1"]
    ).toMatchObject({
      name: "Test Performer",
      country: "JP",
      birthdate: "1990-01-01",
      gender: "FEMALE",
      alias_list: ["Alias One", "Alias Two"],
    });
  });
});

describe("persistence", () => {
  it("survives a reload", () => {
    ignoreScene(sceneItem("ABC-001"));
    dpIgnore.reload();
    expect(dpIgnore.count().scenes).toBe(1);
  });

  it("reads a corrupt record as empty instead of throwing", () => {
    localStorage.setItem(DP_IGNORE_KEY, "{not json");
    dpIgnore.reload();
    expect(ignoreStore()).toMatchObject({ scenes: {}, performers: {} });
  });
});

describe("the per-kind cap", () => {
  it("drops the oldest and counts what it dropped", () => {
    const scenes: Record<string, unknown> = {};
    for (let i = 0; i < 3001; i++) {
      scenes[`https://box.example/graphql:s${i}`] = {
        at: i,
        title: "",
        date: "",
        code: "",
        cover: "",
        studio: "",
        p: [],
      };
    }
    localStorage.setItem(
      DP_IGNORE_KEY,
      JSON.stringify({ scenes, performers: {}, trimmed: 0 })
    );
    dpIgnore.reload();

    const result = ignoreWrite();
    expect(result.dropped).toBe(1);
    expect(Object.keys(ignoreStore().scenes)).toHaveLength(3000);
    // The one with the lowest `at` is gone.
    expect(
      ignoreStore().scenes["https://box.example/graphql:s0"]
    ).toBeUndefined();
    expect(ignoreStore().trimmed).toBe(1);
  });
});

describe("export and import", () => {
  it("exports the v1 shape", () => {
    ignoreScene(sceneItem("ABC-001"));
    const exported = JSON.parse(dpIgnore.exportJSON());
    expect(exported.version).toBe(1);
    expect(exported.scenes).toHaveProperty(
      "https://stashdb.org/graphql:scene-abc-001"
    );
    expect(exported.performers).toEqual({});
    expect(exported.trimmed).toBe(0);
  });

  it("adds what is missing and skips what is already there", () => {
    ignoreScene(sceneItem("ABC-001"));
    const file = JSON.stringify({
      version: 1,
      scenes: {
        "https://stashdb.org/graphql:scene-abc-001": {
          at: 1,
          title: "Already here",
          code: "ABC-001",
          date: "",
          studio: "",
          cover: "",
          p: [],
        },
        "https://stashdb.org/graphql:scene-abc-002": {
          at: 2,
          title: "New",
          code: "ABC-002",
          date: "",
          studio: "",
          cover: "",
          p: [],
          extra: "not carried through",
        },
      },
      performers: {},
    });

    const result = dpIgnore.importJSON(file);
    expect(result).toMatchObject({
      ok: true,
      added: 1,
      skipped: 1,
      invalid: 0,
    });

    const stored = ignoreStore().scenes[
      "https://stashdb.org/graphql:scene-abc-002"
    ] as unknown as Record<string, unknown>;
    expect(stored.title).toBe("New");
    expect(stored.extra).toBeUndefined();
  });

  it("counts invalid keys and entries", () => {
    const result = dpIgnore.importJSON(
      JSON.stringify({
        version: 1,
        scenes: {
          "not-a-key": { at: 1 },
          "https://stashdb.org/graphql:ok": "not an object",
        },
      })
    );
    expect(result.invalid).toBe(2);
    expect(result.added).toBe(0);
  });

  it("reports a file that is not JSON and one that is not ours", () => {
    expect(dpIgnore.importJSON("{")).toMatchObject({
      ok: false,
      fileVersion: 0,
    });
    expect(dpIgnore.importJSON("null")).toMatchObject({ ok: false });
  });
});

describe("ignClip", () => {
  it("trims and caps", () => {
    expect(ignClip("  padded  ", 10)).toBe("padded");
    expect(ignClip("abcdef", 3)).toBe("abc");
    expect(ignClip(null, 3)).toBe("");
  });
});

describe("backfillIgnoredPerformers", () => {
  it("fills the profile from the store, not from the source", async () => {
    getStashBoxes.mockResolvedValue([
      { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
    ]);
    catalogPerformer.mockResolvedValue({
      id: "p1",
      name: "A",
      image: "",
      gender: "FEMALE",
      birth_date: "1990-01-02",
      country: "JP",
      aliases: ["B"],
    });
    ignorePerformer({
      endpoint: "https://stashdb.org/graphql",
      stashId: "p1",
      name: "A",
    });

    await expect(backfillIgnoredPerformers(5)).resolves.toBe(1);

    expect(catalogPerformer).toHaveBeenCalledWith(
      "https://stashdb.org/graphql",
      "p1"
    );
    const record = ignoreStore().performers["https://stashdb.org/graphql:p1"];
    expect(record).toMatchObject({
      country: "JP",
      birthdate: "1990-01-02",
      gender: "FEMALE",
    });
    expect(record?.alias_list).toEqual(["B"]);
  });

  it("leaves a record alone when the store has no profile", async () => {
    getStashBoxes.mockResolvedValue([
      { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
    ]);
    catalogPerformer.mockResolvedValue(null);
    ignorePerformer({
      endpoint: "https://stashdb.org/graphql",
      stashId: "p2",
      name: "B",
    });

    await expect(backfillIgnoredPerformers(5)).resolves.toBe(0);
    expect(
      ignoreStore().performers["https://stashdb.org/graphql:p2"]?.gender
    ).toBeUndefined();
  });
});
