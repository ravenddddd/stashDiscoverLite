import { describe, expect, it } from "vitest";
import {
  entitySources,
  firstEnabledSource,
  orderedSources,
  parseSourceOrder,
  pickEntitySource,
  reconcileSources,
  savedSources,
} from "@/config/source-order";

const BOXES = [
  { endpoint: "https://javstash.org/graphql", name: "JAVStash" },
  { endpoint: "https://stashdb.org/graphql", name: "StashDB" },
];

describe("parseSourceOrder", () => {
  it("reads the stored list", () => {
    expect(
      parseSourceOrder(
        JSON.stringify([
          { endpoint: "https://javstash.org/graphql", enabled: true },
          { endpoint: "https://stashdb.org/graphql", enabled: false },
        ])
      )
    ).toEqual([
      { endpoint: "https://javstash.org/graphql", enabled: true },
      { endpoint: "https://stashdb.org/graphql", enabled: false },
    ]);
  });

  it("is null for anything that is not a list", () => {
    expect(parseSourceOrder("")).toBeNull();
    expect(parseSourceOrder(undefined)).toBeNull();
    expect(parseSourceOrder("not json")).toBeNull();
    expect(parseSourceOrder('{"endpoint":"x"}')).toBeNull();
    expect(parseSourceOrder("[]")).toBeNull();
  });
});

describe("reconcileSources", () => {
  it("keeps configured endpoints, drops the rest", () => {
    expect(
      reconcileSources(
        [
          { endpoint: "https://gone.example/graphql", enabled: true },
          { endpoint: "https://stashdb.org/graphql", enabled: false },
          { endpoint: "https://javstash.org/graphql", enabled: true },
        ],
        BOXES
      )
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: false },
      { endpoint: "https://javstash.org/graphql", enabled: true },
    ]);
  });

  it("appends a box the list does not mention, turned off", () => {
    // A saved list is the reader's statement of what the plugin may use; a
    // box added in Stash later waits for an explicit switch-on.
    expect(
      reconcileSources(
        [{ endpoint: "https://stashdb.org/graphql", enabled: false }],
        BOXES
      )
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: false },
      { endpoint: "https://javstash.org/graphql", enabled: false },
    ]);
  });

  it("can append a box enabled, for the pre-list fallback", () => {
    expect(
      reconcileSources(
        [{ endpoint: "https://stashdb.org/graphql", enabled: false }],
        BOXES,
        true
      )
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: false },
      { endpoint: "https://javstash.org/graphql", enabled: true },
    ]);
  });
});

describe("savedSources", () => {
  it("reads the stored order when there is one", () => {
    const sources = JSON.stringify([
      { endpoint: "https://stashdb.org/graphql", enabled: true },
      { endpoint: "https://javstash.org/graphql", enabled: false },
    ]);
    expect(savedSources({ sources }, BOXES)).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: true },
      { endpoint: "https://javstash.org/graphql", enabled: false },
    ]);
  });

  it("migrates a v20 preferredBox to the front", () => {
    expect(
      savedSources({ preferredBox: "https://stashdb.org/graphql" }, BOXES)
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: true },
      { endpoint: "https://javstash.org/graphql", enabled: true },
    ]);
    // A box name worked in v20 too.
    expect(savedSources({ preferredBox: "JAVStash" }, BOXES)[0]?.endpoint).toBe(
      "https://javstash.org/graphql"
    );
  });

  it("starts with every configured box enabled", () => {
    expect(savedSources({}, BOXES)).toEqual([
      { endpoint: "https://javstash.org/graphql", enabled: true },
      { endpoint: "https://stashdb.org/graphql", enabled: true },
    ]);
  });
});

describe("firstEnabledSource", () => {
  it("picks the first enabled entry", () => {
    const sources = JSON.stringify([
      { endpoint: "https://javstash.org/graphql", enabled: false },
      { endpoint: "https://stashdb.org/graphql", enabled: true },
    ]);
    expect(firstEnabledSource(BOXES, { sources })?.name).toBe("StashDB");
  });

  it("is null when every source is off", () => {
    const sources = JSON.stringify([
      { endpoint: "https://javstash.org/graphql", enabled: false },
      { endpoint: "https://stashdb.org/graphql", enabled: false },
    ]);
    expect(firstEnabledSource(BOXES, { sources })).toBeNull();
  });
});

describe("orderedSources", () => {
  const stored = JSON.stringify([
    { endpoint: "https://javstash.org/graphql", enabled: true },
    { endpoint: "https://stashdb.org/graphql", enabled: true },
  ]);

  it("moves the session pick to the front", () => {
    expect(
      orderedSources({ sources: stored }, BOXES, "https://stashdb.org/graphql")
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", enabled: true },
      { endpoint: "https://javstash.org/graphql", enabled: true },
    ]);
  });

  it("ignores a pick that is unknown or switched off", () => {
    const oneOff = JSON.stringify([
      { endpoint: "https://javstash.org/graphql", enabled: true },
      { endpoint: "https://stashdb.org/graphql", enabled: false },
    ]);
    expect(
      orderedSources(
        { sources: oneOff },
        BOXES,
        "https://stashdb.org/graphql"
      )[0]?.endpoint
    ).toBe("https://javstash.org/graphql");
    expect(
      orderedSources(
        { sources: stored },
        BOXES,
        "https://gone.example/graphql"
      )[0]?.endpoint
    ).toBe("https://javstash.org/graphql");
  });

  it("treats a pick that names the default as no pick", () => {
    // The session follows the order; a stored pick for the same source does
    // not survive a reorder that puts another source first.
    expect(
      orderedSources(
        { sources: stored },
        BOXES,
        "https://javstash.org/graphql"
      ).map((entry) => entry.endpoint)
    ).toEqual(["https://javstash.org/graphql", "https://stashdb.org/graphql"]);
  });

  it("feeds firstEnabledSource", () => {
    expect(
      firstEnabledSource(
        BOXES,
        { sources: stored },
        "https://stashdb.org/graphql"
      )?.name
    ).toBe("StashDB");
  });
});

describe("entitySources", () => {
  const nameFor = (endpoint: string, fallback?: string) => fallback ?? endpoint;

  it("keeps the enabled sources that carry the entity, in settings order", () => {
    const settings = {
      sources: JSON.stringify([
        { endpoint: "https://stashdb.org/graphql", enabled: true },
        { endpoint: "https://javstash.org/graphql", enabled: true },
      ]),
    };
    const links = [
      { endpoint: "https://javstash.org/graphql", stash_id: "j-1" },
      { endpoint: "https://stashdb.org/graphql", stash_id: "s-1" },
    ];
    expect(entitySources(links, BOXES, settings, nameFor)).toEqual([
      {
        endpoint: "https://stashdb.org/graphql",
        boxId: "s-1",
        boxIds: ["s-1"],
        name: "StashDB",
      },
      {
        endpoint: "https://javstash.org/graphql",
        boxId: "j-1",
        boxIds: ["j-1"],
        name: "JAVStash",
      },
    ]);
  });

  it("keeps every id the source links the entity to", () => {
    const settings = {
      sources: JSON.stringify([
        { endpoint: "https://javstash.org/graphql", enabled: true },
      ]),
    };
    const found = entitySources(
      [
        { endpoint: "https://javstash.org/graphql", stash_id: "j-1" },
        { endpoint: "https://javstash.org/graphql", stash_id: "j-2" },
      ],
      BOXES,
      settings,
      nameFor
    );
    expect(found[0]?.boxId).toBe("j-1");
    expect(found[0]?.boxIds).toEqual(["j-1", "j-2"]);
  });

  it("drops a source the settings switched off", () => {
    const settings = {
      sources: JSON.stringify([
        { endpoint: "https://stashdb.org/graphql", enabled: false },
        { endpoint: "https://javstash.org/graphql", enabled: true },
      ]),
    };
    const links = [
      { endpoint: "https://javstash.org/graphql", stash_id: "j-1" },
      { endpoint: "https://stashdb.org/graphql", stash_id: "s-1" },
    ];
    const found = entitySources(links, BOXES, settings, nameFor);
    expect(found.map((source) => source.endpoint)).toEqual([
      "https://javstash.org/graphql",
    ]);
  });
});

describe("pickEntitySource", () => {
  const candidates = [
    {
      endpoint: "https://javstash.org/graphql",
      boxId: "j",
      boxIds: ["j"],
      name: "JAVStash",
    },
    {
      endpoint: "https://stashdb.org/graphql",
      boxId: "s",
      boxIds: ["s"],
      name: "StashDB",
    },
  ];

  it("prefers the page's own choice", () => {
    expect(
      pickEntitySource(candidates, "https://stashdb.org/graphql", null)
        ?.endpoint
    ).toBe("https://stashdb.org/graphql");
  });

  it("falls back to the session pick", () => {
    expect(
      pickEntitySource(candidates, null, "https://stashdb.org/graphql")
        ?.endpoint
    ).toBe("https://stashdb.org/graphql");
  });

  it("falls back to the first candidate, and ignores one that carries nothing", () => {
    expect(pickEntitySource(candidates, null, null)?.endpoint).toBe(
      "https://javstash.org/graphql"
    );
    expect(
      pickEntitySource(candidates, "https://other.example/graphql", null)
        ?.endpoint
    ).toBe("https://javstash.org/graphql");
  });
});
