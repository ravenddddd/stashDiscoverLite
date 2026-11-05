import { describe, expect, it } from "vitest";
import {
  buildPerformerIndex,
  hasSameSourceConflict,
  indexRemember,
  planPerformer,
  planPerformerList,
} from "../../src/data/performer-index";
import type {
  LocalPerformerRecord,
  RawLocalPerformer,
} from "../../src/data/performer-types";

const BOX = "https://stashdb.org/graphql";

function performer(
  overrides: Partial<RawLocalPerformer> = {}
): RawLocalPerformer {
  return { id: "1", name: "Aika Honda", ...overrides };
}

describe("buildPerformerIndex", () => {
  it("indexes ids only for the requested source, case-insensitively", () => {
    const index = buildPerformerIndex("HTTPS://STASHDB.ORG/graphql", [
      performer({
        stash_ids: [
          { endpoint: "https://stashdb.org/graphql", stash_id: "ABC" },
          { endpoint: "https://javstash.org/graphql", stash_id: "xyz" },
        ],
      }),
    ]);
    expect(index.byStashId.abc?.id).toBe("1");
    expect(index.byStashId.xyz).toBeUndefined();
  });

  it("indexes the normalised name", () => {
    const index = buildPerformerIndex(BOX, [performer({ name: "ＡＩＫＡ" })]);
    expect(index.byName.aika).toHaveLength(1);
  });

  it("splits aliases that arrive as one joined string", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ alias_list: ["An Mitsumi, Fujii Ranran, 蜜美杏"] }),
    ]);
    expect(index.byAlias.anmitsumi).toHaveLength(1);
    expect(index.byAlias.fujiiranran).toHaveLength(1);
    expect(index.byAlias.蜜美杏).toHaveLength(1);
  });

  it("keeps both performers that share a name", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ id: "1", name: "Aika" }),
      performer({ id: "2", name: "Aika" }),
    ]);
    expect(index.byName.aika?.map((entry) => entry.id)).toEqual(["1", "2"]);
  });

  it("skips rows without an id and puts the timestamp on the index", () => {
    const index = buildPerformerIndex(BOX, [{ name: "No id" }], 123);
    expect(index.byName.noid).toBeUndefined();
    expect(index.at).toBe(123);
  });
});

describe("hasSameSourceConflict", () => {
  const record = (stashIds: LocalPerformerRecord["stash_ids"]) => ({
    id: "1",
    stash_ids: stashIds,
  });

  it("conflicts only on the same source with a different id", () => {
    expect(
      hasSameSourceConflict(
        record([{ endpoint: BOX, stash_id: "old" }]),
        BOX,
        "new"
      )
    ).toBe(true);
  });

  it("accepts the same source with the same id", () => {
    // Stash-box ids are UUIDs and arrive lower-cased; the comparison is
    // deliberately case-sensitive, as it was upstream.
    expect(
      hasSameSourceConflict(
        record([{ endpoint: BOX, stash_id: "a1" }]),
        BOX,
        "a1"
      )
    ).toBe(false);
  });

  it("accepts ids from other sources", () => {
    expect(
      hasSameSourceConflict(
        record([{ endpoint: "https://javstash.org/graphql", stash_id: "x" }]),
        BOX,
        "a1"
      )
    ).toBe(false);
  });

  it("treats a record with no ids as no conflict", () => {
    expect(hasSameSourceConflict(record(undefined), BOX, "a1")).toBe(false);
  });
});

describe("planPerformer", () => {
  it("matches by id first", () => {
    const index = buildPerformerIndex(BOX, [
      performer({
        id: "local-1",
        stash_ids: [{ endpoint: BOX, stash_id: "box-1" }],
      }),
    ]);
    expect(
      planPerformer(BOX, { id: "box-1", name: "Someone Else" }, index)
    ).toEqual({
      boxId: "box-1",
      name: "Someone Else",
      how: "id",
      rec: index.byStashId["box-1"],
    });
  });

  it("matches across spelling differences", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ id: "local-1", name: "Aika Honda" }),
    ]);
    const plan = planPerformer(
      BOX,
      { id: "box-1", name: "ＡＩＫＡ-Honda" },
      index
    );
    expect(plan.how).toBe("name");
    expect(plan.rec?.id).toBe("local-1");
  });

  it("reports ambiguity rather than guessing", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ id: "1", name: "Aika" }),
      performer({ id: "2", name: "Aika" }),
    ]);
    expect(planPerformer(BOX, { id: "box-1", name: "Aika" }, index).how).toBe(
      "ambiguous"
    );
  });

  it("rules out a candidate that already has a different id from this source", () => {
    const index = buildPerformerIndex(BOX, [
      performer({
        id: "1",
        name: "Aika",
        stash_ids: [{ endpoint: BOX, stash_id: "other" }],
      }),
      performer({ id: "2", name: "Aika" }),
    ]);
    const plan = planPerformer(BOX, { id: "box-1", name: "Aika" }, index);
    expect(plan.how).toBe("name");
    expect(plan.rec?.id).toBe("2");
  });

  it("falls back to an alias, including one from the bracketed name", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ id: "1", name: "三上悠亜", alias_list: ["Yua Mikami"] }),
    ]);
    const plan = planPerformer(BOX, { id: "box-1", name: "Yua Mikami" }, index);
    expect(plan.how).toBe("alias");
    expect(plan.rec?.id).toBe("1");
  });

  it("calls an unknown performer new", () => {
    const index = buildPerformerIndex(BOX, [
      performer({ id: "1", name: "Aika" }),
    ]);
    expect(planPerformer(BOX, { id: "box-2", name: "Nobody" }, index)).toEqual({
      boxId: "box-2",
      name: "Nobody",
      how: "new",
      rec: null,
    });
  });
});

describe("indexRemember", () => {
  it("makes a just-linked performer findable by id and name", () => {
    const index = buildPerformerIndex(BOX, []);
    indexRemember(
      index,
      { id: "new-1", name: "ＡＩＫＡ", stash_ids: [] },
      BOX,
      "BOX-9"
    );
    expect(index.byStashId["box-9"]?.id).toBe("new-1");
    expect(index.byName.aika?.[0]?.id).toBe("new-1");
  });
});

describe("planPerformerList", () => {
  it("drops empty rows and repeated ids", () => {
    const index = buildPerformerIndex(BOX, []);
    const plan = planPerformerList(
      BOX,
      [
        { id: "1", name: "A" },
        { id: "1", name: "A again" },
        { id: null, name: "No id" },
        null,
        { id: "2", name: "B" },
      ],
      index
    );
    expect(plan.map((entry) => entry.boxId)).toEqual(["1", "2"]);
  });
});
