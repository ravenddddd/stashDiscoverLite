import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SUBSCRIBED_FIELD,
  fetchFlag,
  fetchKeys,
  subscriptionKey,
  writeFlag,
} from "@/features/entity/subscription-api";

type Reply = (query: string) => unknown;

/** Answers each GraphQL call from the query text, so both kinds can be served. */
function stubFetch(reply: Reply) {
  const mock = vi.fn(
    async (
      _url: string,
      init: RequestInit
    ): Promise<{ json(): Promise<unknown> }> => {
      const body = JSON.parse(String(init.body)) as { query: string };
      return { json: async () => ({ data: reply(body.query) }) };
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

describe("fetchFlag", () => {
  it("reads presence, not a value", async () => {
    stubFetch(() => ({
      findPerformer: { custom_fields: { [SUBSCRIBED_FIELD]: "yes" } },
    }));
    await expect(fetchFlag("performer", "7")).resolves.toBe(true);
  });

  it("is false when the map holds other fields only", async () => {
    stubFetch(() => ({ findStudio: { custom_fields: { other: "1" } } }));
    await expect(fetchFlag("studio", "3")).resolves.toBe(false);
  });

  it("reads a tag's flag the same way", async () => {
    stubFetch(() => ({
      findTag: { custom_fields: { [SUBSCRIBED_FIELD]: "true" } },
    }));
    await expect(fetchFlag("tag", "45")).resolves.toBe(true);
  });

  it("is null when Stash does not hold the entity", async () => {
    stubFetch(() => ({ findPerformer: null }));
    await expect(fetchFlag("performer", "404")).resolves.toBeNull();
  });

  it("asks for one entity by id", async () => {
    const mock = stubFetch(() => ({ findPerformer: { custom_fields: {} } }));
    await fetchFlag("performer", "7");
    const body = lastBody(mock);
    expect(body.query).toContain("findPerformer(id:$id)");
    expect(body.variables).toEqual({ id: "7" });
  });
});

describe("fetchKeys", () => {
  it("merges every kind into kind:id keys", async () => {
    stubFetch((query) => {
      if (query.includes("findPerformers")) {
        return { findPerformers: { performers: [{ id: "1" }, { id: "2" }] } };
      }
      if (query.includes("findTags")) {
        return { findTags: { tags: [{ id: "4" }] } };
      }
      return { findStudios: { studios: [{ id: "3" }] } };
    });
    await expect(fetchKeys()).resolves.toEqual(
      new Set(["performer:1", "performer:2", "studio:3", "tag:4"])
    );
  });

  it("asks for the field's presence, without a value", async () => {
    const mock = stubFetch(() => ({
      findPerformers: { performers: [] },
      findStudios: { studios: [] },
    }));
    await fetchKeys();
    const criterion = (
      lastBody(mock, 0).variables.f as {
        custom_fields: Array<Record<string, unknown>>;
      }
    ).custom_fields[0];
    expect(criterion).toEqual({
      field: SUBSCRIBED_FIELD,
      value: [".+"],
      modifier: "MATCHES_REGEX",
    });
  });
});

describe("writeFlag", () => {
  it("marks by setting only this one key", async () => {
    const mock = stubFetch(() => ({ performerUpdate: { id: "7" } }));
    await writeFlag("performer", "7", true);
    const body = lastBody(mock);
    expect(body.query).toContain("performerUpdate(input:$input){id}");
    expect(body.variables).toEqual({
      input: {
        id: "7",
        custom_fields: { partial: { [SUBSCRIBED_FIELD]: "true" } },
      },
    });
  });

  it("clears by removing the key rather than storing false", async () => {
    const mock = stubFetch(() => ({ studioUpdate: { id: "3" } }));
    await writeFlag("studio", "3", false);
    const body = lastBody(mock);
    expect(body.query).toContain("StudioUpdateInput");
    expect(body.variables).toEqual({
      input: {
        id: "3",
        custom_fields: { remove: [SUBSCRIBED_FIELD] },
      },
    });
  });

  it("marks a tag through tagUpdate", async () => {
    const mock = stubFetch(() => ({ tagUpdate: { id: "45" } }));
    await writeFlag("tag", "45", true);
    const body = lastBody(mock);
    expect(body.query).toContain("tagUpdate(input:$input){id}");
    expect(body.query).toContain("TagUpdateInput");
    expect(body.variables).toEqual({
      input: {
        id: "45",
        custom_fields: { partial: { [SUBSCRIBED_FIELD]: "true" } },
      },
    });
  });
});

describe("subscriptionKey", () => {
  it("names an entity by kind and local id", () => {
    expect(subscriptionKey("studio", "12")).toBe("studio:12");
  });
});
