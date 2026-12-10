import { afterEach, describe, expect, it, vi } from "vitest";
import { STATE_FIELD } from "@/data/state-field";
import {
  entityStateKey,
  fetchState,
  fetchStates,
  writeState,
} from "@/features/entity/state/api";

type Reply = (query: string) => unknown;

/** Answers each GraphQL call from the query text, so both kinds can be served. */
function stubFetch(reply: Reply) {
  const mock = vi.fn(
    async (
      _url: string,
      init: RequestInit
    ): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> => {
      const body = JSON.parse(String(init.body)) as { query: string };
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: reply(body.query) }),
      };
    }
  );
  vi.stubGlobal("fetch", mock);
  vi.stubGlobal("document", { baseURI: "http://stash.local/" });
  return mock;
}

function lastBody(mock: ReturnType<typeof stubFetch>, index = -1) {
  const calls = mock.mock.calls;
  const call = calls[index < 0 ? calls.length + index : index] as [
    string,
    RequestInit,
  ];
  return JSON.parse(String(call[1].body)) as {
    query: string;
    variables: Record<string, unknown>;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchState", () => {
  it("reads the two defined values, whatever their spelling", async () => {
    stubFetch(() => ({
      findPerformer: { custom_fields: { [STATE_FIELD]: " Subscribed " } },
    }));
    await expect(fetchState("performer", "7")).resolves.toBe("subscribed");
  });

  it("reads an ignored tag the same way", async () => {
    stubFetch(() => ({
      findTag: { custom_fields: { [STATE_FIELD]: "ignored" } },
    }));
    await expect(fetchState("tag", "45")).resolves.toBe("ignored");
  });

  it("treats a value neither state defines as no state", async () => {
    stubFetch(() => ({
      findStudio: { custom_fields: { [STATE_FIELD]: "maybe" } },
    }));
    await expect(fetchState("studio", "3")).resolves.toBeNull();
  });

  it("is null when the map holds other fields only", async () => {
    stubFetch(() => ({ findStudio: { custom_fields: { other: "1" } } }));
    await expect(fetchState("studio", "3")).resolves.toBeNull();
  });

  it("is null when Stash does not hold the entity", async () => {
    stubFetch(() => ({ findPerformer: null }));
    await expect(fetchState("performer", "404")).resolves.toBeNull();
  });

  it("asks for one entity by id", async () => {
    const mock = stubFetch(() => ({ findPerformer: { custom_fields: {} } }));
    await fetchState("performer", "7");
    const body = lastBody(mock);
    expect(body.query).toContain("findPerformer(id:$id)");
    expect(body.variables).toEqual({ id: "7" });
  });
});

describe("fetchStates", () => {
  it("merges every kind into kind:id -> state", async () => {
    stubFetch((query) => {
      if (query.includes("findPerformers")) {
        return {
          findPerformers: {
            performers: [
              { id: "1", custom_fields: { [STATE_FIELD]: "subscribed" } },
              { id: "2", custom_fields: { [STATE_FIELD]: "ignored" } },
              { id: "9", custom_fields: { other: "1" } },
            ],
          },
        };
      }
      if (query.includes("findTags")) {
        return {
          findTags: {
            tags: [{ id: "4", custom_fields: { [STATE_FIELD]: "subscribed" } }],
          },
        };
      }
      return {
        findStudios: {
          studios: [{ id: "3", custom_fields: { [STATE_FIELD]: "ignored" } }],
        },
      };
    });
    const found = await fetchStates();
    expect([...found]).toEqual([
      ["performer:1", "subscribed"],
      ["performer:2", "ignored"],
      ["studio:3", "ignored"],
      ["tag:4", "subscribed"],
    ]);
  });

  it("asks for the field's presence, without a value", async () => {
    const mock = stubFetch(() => ({
      findPerformers: { performers: [] },
      findStudios: { studios: [] },
    }));
    await fetchStates();
    const criterion = (
      lastBody(mock, 0).variables.f as {
        custom_fields: Array<Record<string, unknown>>;
      }
    ).custom_fields[0];
    expect(criterion).toEqual({
      field: STATE_FIELD,
      value: [".+"],
      modifier: "MATCHES_REGEX",
    });
  });
});

describe("writeState", () => {
  it("sets one value, leaving the other states off by construction", async () => {
    const mock = stubFetch(() => ({ performerUpdate: { id: "7" } }));
    await writeState("performer", "7", "ignored");
    const body = lastBody(mock);
    expect(body.query).toContain("performerUpdate(input:$input){id}");
    expect(body.variables).toEqual({
      input: {
        id: "7",
        custom_fields: { partial: { [STATE_FIELD]: "ignored" } },
      },
    });
  });

  it("clears by removing the key rather than storing an empty state", async () => {
    const mock = stubFetch(() => ({ studioUpdate: { id: "3" } }));
    await writeState("studio", "3", null);
    const body = lastBody(mock);
    expect(body.query).toContain("StudioUpdateInput");
    expect(body.variables).toEqual({
      input: {
        id: "3",
        custom_fields: { remove: [STATE_FIELD] },
      },
    });
  });

  it("writes a tag through tagUpdate", async () => {
    const mock = stubFetch(() => ({ tagUpdate: { id: "45" } }));
    await writeState("tag", "45", "subscribed");
    const body = lastBody(mock);
    expect(body.query).toContain("tagUpdate(input:$input){id}");
    expect(body.query).toContain("TagUpdateInput");
    expect(body.variables).toEqual({
      input: {
        id: "45",
        custom_fields: { partial: { [STATE_FIELD]: "subscribed" } },
      },
    });
  });
});

describe("entityStateKey", () => {
  it("names an entity by kind and local id", () => {
    expect(entityStateKey("studio", "12")).toBe("studio:12");
  });
});
