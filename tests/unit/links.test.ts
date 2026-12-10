/**
 * The three stash-id link lookups, which share one queue.
 *
 * A performer, studio and tag are all "the local record whose stash_ids carry
 * this box id": one query per endpoint, coalesced across the cards that mount
 * together and cached for the page. These tests drive each kind through the
 * shared behaviour and keep the kind-specific edges (query fields, state,
 * batch size) beside it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import { lookupPerformers, resetPerformerLinks } from "@/data/performer-links";
import { lookupStudios, resetStudioLinks } from "@/data/studio-links";
import { lookupTags, resetTagLinks } from "@/data/tag-links";

const ENDPOINT = "https://javstash.org/graphql";

interface Kind {
  name: string;
  lookup: (
    endpoint: string,
    ids: string[]
  ) => Promise<Map<string, Record<string, unknown>>>;
  reset: () => void;
  field: string;
  list: string;
  prefix: string;
  localId: string;
  /** The kind's row fields beyond id/name, as the query returns them. */
  row: Record<string, unknown>;
  /** The local record the card gets back. */
  expected: Record<string, unknown>;
  /** Whether a local row carries the plugin's subscribed/ignored state. */
  hasState: boolean;
  /** A batch split, where the kind sets its own chunk size. */
  batch?: { ids: number; calls: number };
}

const kinds: Kind[] = [
  {
    name: "performer",
    lookup: (endpoint, ids) =>
      lookupPerformers(endpoint, ids) as unknown as Promise<
        Map<string, Record<string, unknown>>
      >,
    reset: resetPerformerLinks,
    field: "findPerformers",
    list: "performers",
    prefix: "BOX",
    localId: "42",
    row: {
      gender: "FEMALE",
      birthdate: "2000-01-02",
      country: "JP",
      image_path: "/performer/42/image",
    },
    expected: {
      id: "42",
      name: "Local",
      birth_date: "2000-01-02",
      country: "JP",
      image_path: "/performer/42/image",
    },
    hasState: true,
  },
  {
    name: "studio",
    lookup: (endpoint, ids) =>
      lookupStudios(endpoint, ids) as unknown as Promise<
        Map<string, Record<string, unknown>>
      >,
    reset: resetStudioLinks,
    field: "findStudios",
    list: "studios",
    prefix: "S",
    localId: "2",
    row: {},
    expected: { id: "2", name: "Local" },
    hasState: false,
    batch: { ids: 41, calls: 3 },
  },
  {
    name: "tag",
    lookup: (endpoint, ids) =>
      lookupTags(endpoint, ids) as unknown as Promise<
        Map<string, Record<string, unknown>>
      >,
    reset: resetTagLinks,
    field: "findTags",
    list: "tags",
    prefix: "T",
    localId: "2",
    row: {},
    expected: { id: "2", name: "Local", state: null },
    hasState: true,
  },
];

function answer(kind: Kind, rows: Record<string, unknown>[]): unknown {
  return { [kind.field]: { [kind.list]: rows } };
}

function row(kind: Kind, boxId: string, extra = {}): Record<string, unknown> {
  return {
    id: kind.localId,
    name: "Local",
    ...kind.row,
    stash_ids: [{ endpoint: ENDPOINT, stash_id: boxId }],
    ...extra,
  };
}

describe.each(kinds)("$name links", (kind) => {
  afterEach(() => {
    kind.reset();
    callGQL.mockReset();
  });

  it("maps a box id to the local record by stash id", async () => {
    const boxId = `${kind.prefix}-1`;
    callGQL.mockResolvedValue(answer(kind, [row(kind, boxId)]));

    const result = await kind.lookup(ENDPOINT, [boxId]);

    expect(result.get(boxId)).toMatchObject(kind.expected);
    const query = String(callGQL.mock.calls[0]?.[0]);
    // One query for the whole card, not one alias per id.
    expect(query.match(new RegExp(kind.field, "g"))).toHaveLength(1);
    expect(query).toContain(`stash_ids:["${boxId}"]`);
  });

  it("coalesces the lookups made together into one query", async () => {
    callGQL.mockResolvedValue(answer(kind, []));
    await Promise.all([
      kind.lookup(ENDPOINT, [`${kind.prefix}-1`]),
      kind.lookup(ENDPOINT, [`${kind.prefix}-2`]),
    ]);
    expect(callGQL).toHaveBeenCalledTimes(1);
    expect(String(callGQL.mock.calls[0]?.[0])).toContain(`${kind.prefix}-2`);
  });

  it("caches matches and misses", async () => {
    callGQL.mockResolvedValue(answer(kind, []));

    await kind.lookup(ENDPOINT, [`${kind.prefix}-1`]);
    await kind.lookup(ENDPOINT, [`${kind.prefix}-1`]);

    expect(callGQL).toHaveBeenCalledTimes(1);
  });

  it("ignores a row whose stash id does not match", async () => {
    callGQL.mockResolvedValue(
      answer(kind, [
        {
          id: kind.localId,
          stash_ids: [{ endpoint: ENDPOINT, stash_id: "OTHER" }],
        },
      ])
    );

    const result = await kind.lookup(ENDPOINT, [`${kind.prefix}-1`]);
    expect(result.size).toBe(0);
  });

  it.runIf(kind.hasState)(
    "reads the plugin's state off the local record",
    async () => {
      const boxId = `${kind.prefix}-1`;
      callGQL.mockResolvedValue(
        answer(kind, [
          row(kind, boxId, {
            custom_fields: {
              "plugin.stashDiscoverLite.state": "subscribed",
            },
          }),
        ])
      );

      const result = await kind.lookup(ENDPOINT, [boxId]);
      expect(result.get(boxId)?.state).toBe("subscribed");
      // The popover needs the field in the answer to have it at all.
      expect(String(callGQL.mock.calls[0]?.[0])).toContain("custom_fields");
    }
  );

  it.runIf(kind.batch)(
    "splits a long list into its own batch size",
    async () => {
      callGQL.mockResolvedValue(answer(kind, []));
      const count = kind.batch?.ids ?? 0;
      const ids = Array.from(
        { length: count },
        (_, index) => `${kind.prefix}-${index}`
      );

      await kind.lookup(ENDPOINT, ids);

      expect(callGQL).toHaveBeenCalledTimes(kind.batch?.calls ?? 0);
    }
  );
});

describe("performer links' own edges", () => {
  afterEach(() => {
    resetPerformerLinks();
    callGQL.mockReset();
  });

  it("compares endpoint and id without case", async () => {
    callGQL.mockResolvedValue({
      findPerformers: {
        performers: [
          {
            id: "7",
            stash_ids: [
              {
                endpoint: "https://StashDB.org/graphql",
                stash_id: "box-1",
              },
            ],
          },
        ],
      },
    });

    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(result.get("BOX-1")?.id).toBe("7");
  });

  it("returns nothing when the query fails, and retries next time", async () => {
    callGQL.mockRejectedValueOnce(new Error("down"));
    await expect(
      lookupPerformers("https://stashdb.org/graphql", ["BOX-1"])
    ).resolves.toEqual(new Map());

    callGQL.mockResolvedValue({
      findPerformers: {
        performers: [
          {
            id: "7",
            stash_ids: [
              { endpoint: "https://stashdb.org/graphql", stash_id: "BOX-1" },
            ],
          },
        ],
      },
    });
    const retried = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(retried.get("BOX-1")?.id).toBe("7");
  });
});
