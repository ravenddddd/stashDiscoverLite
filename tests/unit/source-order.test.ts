import { describe, expect, it } from "vitest";
import {
  firstEnabledSource,
  orderedSources,
  parseSourceOrder,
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

  it("appends a box the list does not mention, enabled", () => {
    expect(
      reconcileSources(
        [{ endpoint: "https://stashdb.org/graphql", enabled: false }],
        BOXES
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
