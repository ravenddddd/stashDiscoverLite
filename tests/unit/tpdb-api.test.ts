import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callBoxGQL } from "../../src/api/boxes";
import {
  callBoxPerformerList,
  callBoxSceneList,
  resetTpdbCaches,
} from "../../src/api/tpdb";
import { resetBoxGates } from "../../src/lib/http";

vi.mock("../../src/api/boxes", () => ({ callBoxGQL: vi.fn() }));
const mockBoxGQL = vi.mocked(callBoxGQL);

const TPDB = { endpoint: "https://api.theporndb.net/graphql", api_key: "key" };
const STASHDB = { endpoint: "https://stashdb.org/graphql" };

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

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  };
}

function stubFetch(...responses: unknown[]) {
  const mock = vi.fn();
  for (const item of responses) mock.mockResolvedValueOnce(item);
  vi.stubGlobal("fetch", mock);
  return mock;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", memoryStorage());
  resetTpdbCaches();
  resetBoxGates();
  mockBoxGQL.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the REST request", () => {
  it("sends the key as a bearer token", async () => {
    const mock = stubFetch(response({ data: [], meta: { last_page: 1 } }));
    await callBoxSceneList(TPDB, { per_page: 10, page: 1 });

    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://api.theporndb.net/scenes");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer key"
    );
  });

  it("retries a 401 once after a pause", async () => {
    const mock = stubFetch(
      response({}, 401),
      response({ data: [{ id: 1 }], meta: { last_page: 1 } })
    );

    const call = callBoxSceneList(TPDB, { per_page: 10, page: 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(600);

    await expect(call).resolves.toMatchObject({ count: 1 });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("retries a 429 after the backoff", async () => {
    const mock = stubFetch(
      response({}, 429),
      response({ data: [{ id: 1 }], meta: { last_page: 1 } })
    );

    const call = callBoxSceneList(TPDB, { per_page: 10, page: 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(call).resolves.toMatchObject({ count: 1 });
    expect(mock).toHaveBeenCalledTimes(2);
  });
});

describe("resolving a performer", () => {
  it("takes a parent uuid straight from the sub-resource", async () => {
    const mock = stubFetch(
      response({ data: [{ id: 1 }], meta: { last_page: 1 } })
    );

    await callBoxSceneList(TPDB, {
      performers: { value: ["uuid-1"] },
      direction: "DESC",
      per_page: 10,
      page: 1,
    });

    expect(mock.mock.calls[0]?.[0]).toContain(
      "/performers/uuid-1/scenes?per_page=10&page=1"
    );
  });

  it("falls back to the integer id when the sub-resource 404s", async () => {
    const mock = stubFetch(
      response({}, 404),
      response({ data: { _id: 42, is_parent: true } }),
      response({ data: [{ id: 7 }], meta: { last_page: 1 } })
    );

    const result = await callBoxSceneList(TPDB, {
      performers: { value: ["uuid-1"] },
      direction: "DESC",
      per_page: 10,
      page: 1,
    });

    expect(result?.count).toBe(1);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(mock.mock.calls[2]?.[0]).toContain("performers[42]=x");
  });

  it("does not cache a site-level record as usable", async () => {
    stubFetch(
      response({}, 404),
      response({ data: { _id: 9, is_parent: false } })
    );

    const result = await callBoxSceneList(TPDB, {
      performers: { value: ["site-level"] },
      direction: "DESC",
      per_page: 10,
      page: 1,
    });

    expect(result).toMatchObject({ count: 0, skipped: ["site-level"] });

    // The next call still probes the sub-resource, but the bad marker stops it
    // from resolving the same uuid again.
    const second = stubFetch(response({}, 404));
    await callBoxSceneList(TPDB, {
      performers: { value: ["site-level"] },
      direction: "DESC",
      per_page: 10,
      page: 1,
    });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("matches a performer by exact name when the id cannot be queried", async () => {
    const onNameMatch = vi.fn();
    stubFetch(
      response({}, 404),
      response({ data: { _id: 9, is_parent: false } }),
      response({
        data: [
          { _id: 1, name: "Someone Else" },
          { _id: 2, name: "Test Performer", is_parent: true },
        ],
      }),
      response({ data: [{ id: 7 }], meta: { last_page: 1 } })
    );

    const result = await callBoxSceneList(
      TPDB,
      {
        performers: { value: ["site-level"] },
        direction: "DESC",
        per_page: 10,
        page: 1,
      },
      5000,
      { nameHint: "Test Performer", onNameMatch }
    );

    expect(result?.count).toBe(1);
    expect(onNameMatch).toHaveBeenCalledWith(TPDB.endpoint);
  });
});

describe("the batch query", () => {
  it("uses one batch URL with the date filter", async () => {
    resetTpdbCaches();
    vi.stubGlobal("localStorage", memoryStorage());
    const mock = stubFetch(
      response({ data: { _id: 42, is_parent: true } }),
      response({ data: [{ id: 1 }], meta: { last_page: 1 } })
    );

    await callBoxSceneList(
      TPDB,
      {
        performers: { value: ["uuid-1"] },
        date: { value: "2026-10-01" },
        per_page: 10,
      },
      5000
    );

    const batchUrl = mock.mock.calls[1]?.[0] as string;
    expect(batchUrl).toContain("performers[42]=x");
    expect(batchUrl).toContain("date=2026-10-01");
  });

  it("uses the global page without a performer filter", async () => {
    const mock = stubFetch(response({ data: [], meta: { last_page: 1 } }));
    await callBoxSceneList(TPDB, { per_page: 10, page: 2 });
    expect(mock.mock.calls[0]?.[0]).toContain(
      "/scenes?per_page=10&page=2&orderBy=recently_created"
    );
  });
});

describe("the performer list", () => {
  it("maps gender, birthday and image", async () => {
    const mock = stubFetch(
      response({
        data: [
          {
            id: 5,
            name: "Someone",
            image: "https://cdn/p.jpg",
            extras: { gender: "female", birthday: "1990-01-01" },
          },
        ],
        meta: { total: 1 },
      })
    );

    const result = await callBoxPerformerList(TPDB, { per_page: 5, q: "some" });

    expect(mock.mock.calls[0]?.[0]).toContain("q=some");
    expect(result).toMatchObject({
      count: 1,
      performers: [
        {
          id: 5,
          name: "Someone",
          gender: "FEMALE",
          birth_date: "1990-01-01",
          images: [{ url: "https://cdn/p.jpg" }],
          scene_count: 0,
        },
      ],
    });
  });
});

describe("a non-TPDB box", () => {
  it("goes through the GraphQL client", async () => {
    mockBoxGQL.mockResolvedValue({
      queryScenes: { count: 0, scenes: [], hasMore: false },
    });

    const result = await callBoxSceneList(STASHDB, { per_page: 10 });

    expect(result).toEqual({ count: 0, scenes: [], hasMore: false });
    expect(mockBoxGQL).toHaveBeenCalled();
  });
});
