// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { filterPipeline } from "@/discover/data/pipeline";
import type { LinkedPerformer } from "@/discover/data/source";

const box = {
  endpoint: "https://javstash.org/graphql",
  name: "JavStash",
  host: "javstash.org",
  apiKey: "k",
};

const linked: LinkedPerformer[] = [
  {
    localId: "1",
    stashId: "p1",
    name: "A",
    image: null,
    favorite: false,
  },
  {
    localId: "2",
    stashId: "p2",
    name: "B",
    image: null,
    favorite: false,
  },
];

function scene(
  id: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    code: id.toUpperCase(),
    release_date: "2026-01-01",
    performers: [{ performer: { id: "p1", name: "A" } }],
    ...overrides,
  };
}

function run(
  scenes: unknown[],
  options: {
    owned?: Record<string, true>;
    ignore?: {
      scenes(): Record<string, unknown>;
      performers(): Record<string, unknown>;
    };
    today?: string;
  } = {}
) {
  return filterPipeline({
    scenes: scenes.map((scene) => ({
      scene: scene as Record<string, unknown>,
      endpoint: box.endpoint,
    })),
    boxes: [box],
    ownedKeys: options.owned ?? {},
    linked,
    ignore: options.ignore ?? null,
    today: options.today ?? "2026-11-07",
  });
}

beforeEach(() => {
  localStorage.clear();
});

describe("ownership", () => {
  it("drops a scene owned by its stash id or by its code", () => {
    const result = run([scene("a"), scene("b"), scene("c")], {
      owned: {
        "https://javstash.org/graphql:a": true,
        "code:b": true,
      },
    });
    expect(result.latest.map((item) => item.scene.id)).toEqual(["c"]);
  });
});

describe("ignores", () => {
  const ignore = (scenes: string[], performers: string[] = []) => ({
    scenes: () => Object.fromEntries(scenes.map((key) => [key, true])),
    performers: () => Object.fromEntries(performers.map((key) => [key, true])),
  });

  it("drops an ignored scene", () => {
    const result = run([scene("a"), scene("b")], {
      ignore: ignore(["https://javstash.org/graphql:a"]),
    });
    expect(result.latest.map((item) => item.scene.id)).toEqual(["b"]);
  });

  it("drops a scene only when every library performer in it is ignored", () => {
    const both = scene("both", {
      performers: [
        { performer: { id: "p1", name: "A" } },
        { performer: { id: "p2", name: "B" } },
      ],
    });
    const oneIgnored = run([both], {
      ignore: ignore([], ["https://javstash.org/graphql:p1"]),
    });
    expect(oneIgnored.latest).toHaveLength(1);

    const allIgnored = run([both], {
      ignore: ignore(
        [],
        ["https://javstash.org/graphql:p1", "https://javstash.org/graphql:p2"]
      ),
    });
    expect(allIgnored.latest).toHaveLength(0);
  });
});

describe("dedupe and windows", () => {
  it("keeps one scene per code across sources in a page", () => {
    const result = run([
      scene("a", { code: "ABC-1" }),
      scene("b", { code: "ABC-1" }),
    ]);
    expect(result.latest).toHaveLength(1);
  });

  it("leaves future releases out of the feed", () => {
    const result = run([
      scene("past", { release_date: "2026-01-01" }),
      scene("future", { release_date: "2026-12-01" }),
    ]);
    expect(result.latest.map((item) => item.scene.id)).toEqual(["past"]);
  });

  it("sorts latest newest-first", () => {
    const result = run([
      scene("old", { release_date: "2026-01-01" }),
      scene("new", { release_date: "2026-02-01" }),
    ]);
    expect(result.latest.map((item) => item.scene.id)).toEqual(["new", "old"]);
  });
});

describe("actor groups", () => {
  it("sorts actor groups by count then recency", () => {
    const result = run([
      scene("a", { release_date: "2026-03-01" }),
      scene("b", { release_date: "2026-02-01" }),
      scene("c", {
        release_date: "2026-01-01",
        performers: [{ performer: { id: "p2", name: "B" } }],
      }),
    ]);
    expect(
      result.actorsWithNew.map((group) => group.performer.localId)
    ).toEqual(["1", "2"]);
    const first = result.actorsWithNew[0]!;
    expect(first.items).toHaveLength(2);
    expect(first.newest).toBe("2026-03-01");
  });
});

describe("a mixed feed", () => {
  const other = {
    endpoint: "https://stashdb.org/graphql",
    name: "StashDB",
    host: "stashdb.org",
    apiKey: "k2",
  };

  function runMixed(
    rows: Array<{ scene: Record<string, unknown>; endpoint: string }>,
    options: {
      ignore?: {
        scenes(): Record<string, unknown>;
        performers(): Record<string, unknown>;
      };
    } = {}
  ) {
    return filterPipeline({
      scenes: rows,
      boxes: [box, other],
      ownedKeys: {},
      linked,
      ignore: options.ignore ?? null,
      today: "2026-11-07",
    });
  }

  it("gives every item its own source", () => {
    const result = runMixed([
      { scene: scene("a"), endpoint: box.endpoint },
      {
        scene: scene("b", { code: "B-1" }),
        endpoint: other.endpoint,
      },
    ]);
    const byId = Object.fromEntries(
      result.latest.map((item) => [item.scene.id, item])
    );
    expect(byId.a?.endpoint).toBe(box.endpoint);
    expect(byId.a?.boxName).toBe("JavStash");
    expect(byId.b?.endpoint).toBe(other.endpoint);
    expect(byId.b?.boxName).toBe("StashDB");
  });

  it("reads an ignore record against the row's own source", () => {
    const ignore = (keys: string[]) => ({
      scenes: () => Object.fromEntries(keys.map((key) => [key, true])),
      performers: () => ({}),
    });
    // Same id on two sources: the record on the other source must not hide it.
    const result = runMixed(
      [
        { scene: scene("x"), endpoint: box.endpoint },
        { scene: scene("x", { code: "X-2" }), endpoint: other.endpoint },
      ],
      { ignore: ignore([`${other.endpoint}:x`]) }
    );
    expect(result.latest.map((item) => item.endpoint)).toEqual([box.endpoint]);
  });

  it("keeps one card per code across sources", () => {
    const result = runMixed([
      { scene: scene("a", { code: "ABC-1" }), endpoint: box.endpoint },
      { scene: scene("b", { code: "ABC-1" }), endpoint: other.endpoint },
    ]);
    expect(result.latest).toHaveLength(1);
  });
});
