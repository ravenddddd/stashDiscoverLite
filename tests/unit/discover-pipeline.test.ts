// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { filterPipeline } from "@/features/discover/data/pipeline";
import type { LinkedPerformer } from "@/features/discover/data/source";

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
    state: "subscribed",
  },
  {
    localId: "2",
    stashId: "p2",
    name: "B",
    image: null,
    favorite: false,
    state: "subscribed",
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
  options: { today?: string; linked?: LinkedPerformer[] } = {}
) {
  return filterPipeline({
    scenes: scenes.map((item) => ({
      scene: item as Record<string, unknown>,
      endpoint: box.endpoint,
    })),
    boxes: [box],
    linked: options.linked ?? linked,
    today: options.today ?? "2026-11-08",
  });
}

describe("filterPipeline", () => {
  it("keeps released scenes and drops future ones", () => {
    const result = run([
      scene("a"),
      scene("b", { release_date: "2999-01-01" }),
    ]);
    expect(result.latest.map((item) => item.scene.id)).toEqual(["a"]);
  });

  it("keeps the order the read answered in", () => {
    // The store sorts a feed; re-sorting here would undo the reader's chosen
    // sort (name, the seeded shuffle, …).
    const result = run([
      scene("a", { release_date: "2026-01-01" }),
      scene("b", { release_date: "2026-02-01" }),
    ]);
    expect(result.latest.map((item) => item.scene.id)).toEqual(["a", "b"]);
  });

  it("groups scenes by linked performer", () => {
    const result = run([
      scene("a"),
      scene("b", {
        release_date: "2026-03-01",
        performers: [{ performer: { id: "p2", name: "B" } }],
      }),
      scene("c", {
        performers: [
          { performer: { id: "p1", name: "A" } },
          { performer: { id: "p2", name: "B" } },
        ],
      }),
    ]);
    const byId = Object.fromEntries(
      result.actorsWithNew.map((group) => [
        group.performer.localId,
        group.items.length,
      ])
    );
    expect(byId).toEqual({ "1": 2, "2": 2 });
  });

  it("ignores performers that are not in the library", () => {
    const result = run([
      scene("a", { performers: [{ performer: { id: "p9", name: "X" } }] }),
    ]);
    expect(result.actorsWithNew).toEqual([]);
  });

  it("lists only performers the reader follows, not every co-star", () => {
    // The feed selects scenes by the subscription scope; a scene can enter
    // because one performer on it is followed. The others are in the library
    // and in `latest`, but they are not "new releases" of their own.
    const mixed: LinkedPerformer[] = [
      {
        localId: "1",
        stashId: "p1",
        name: "A",
        image: null,
        favorite: false,
        state: "subscribed",
      },
      {
        localId: "2",
        stashId: "p2",
        name: "B",
        image: null,
        favorite: false,
        state: null,
      },
      {
        localId: "3",
        stashId: "p3",
        name: "C",
        image: null,
        favorite: false,
        state: "ignored",
      },
    ];
    const result = run(
      [
        scene("a"),
        scene("b", { performers: [{ performer: { id: "p2", name: "B" } }] }),
        scene("c", { performers: [{ performer: { id: "p3", name: "C" } }] }),
      ],
      { linked: mixed }
    );
    expect(
      result.actorsWithNew.map((group) => group.performer.localId)
    ).toEqual(["1"]);
    expect(result.actorsWithNew[0]?.items.map((item) => item.scene.id)).toEqual(
      ["a"]
    );
    // The feed itself is not narrowed: the scenes stay in the stream.
    expect(result.latest.map((item) => item.scene.id).sort()).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("shapes each item with its own source", () => {
    const result = run([scene("a")]);
    expect(result.latest[0]?.endpoint).toBe(box.endpoint);
    expect(result.latest[0]?.box.endpoint).toBe(box.endpoint);
  });
});
