// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/api/plugin-op", () => ({ runPluginOp: vi.fn() }));

import { runPluginOp } from "../../src/api/plugin-op";

const mockRun = vi.mocked(runPluginOp);

const EMPTY = {
  version: 1,
  ignore_scenes: [],
  ignore_performers: [],
  followed: [],
  read_marks: {},
  prefs: {},
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freshStore() {
  vi.resetModules();
  return await import("../../src/stores/server-store");
}

beforeEach(() => {
  localStorage.clear();
  mockRun.mockReset();
});

describe("hydration", () => {
  it("uploads local decisions when the server is empty", async () => {
    localStorage.setItem(
      "SDR:dp:ignore.v1",
      JSON.stringify({
        scenes: { "https://e/graphql:s1": { at: 1, title: "T" } },
        performers: {},
        trimmed: 0,
      })
    );
    localStorage.setItem(
      "SDR:dp:follow.v1",
      JSON.stringify({
        performers: {
          p1: {
            stashId: "p1",
            endpoint: "https://e/graphql",
            name: "A",
            addedAt: 2,
          },
        },
      })
    );
    localStorage.setItem(
      "SDR:dp:read.v1",
      JSON.stringify({ marks: { "https://e/graphql:s2": 3 } })
    );
    localStorage.setItem("SDR:dp:prefs", '{"recentDays":30}');
    localStorage.setItem("SDR:dp:notify", "0");

    mockRun.mockResolvedValueOnce(EMPTY);
    mockRun.mockResolvedValueOnce({ applied: 4, errors: [] });

    const store = await freshStore();
    await store.whenStoreReady();

    expect(mockRun).toHaveBeenCalledTimes(2);
    const patch = mockRun.mock.calls[1]?.[0] as {
      op: string;
      payload: { ops: Array<Record<string, unknown>> };
    };
    expect(patch.op).toBe("patch");
    expect(patch.payload.ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: "ignore_scene.set",
          endpoint: "https://e/graphql",
          id: "s1",
        }),
        expect.objectContaining({ op: "follow.set", id: "p1" }),
        expect.objectContaining({
          op: "read.set",
          key: "https://e/graphql:s2",
        }),
        expect.objectContaining({ op: "pref.set", key: "discover" }),
        expect.objectContaining({ op: "pref.set", key: "notify" }),
      ])
    );
  });

  it("rewrites the local keys from the server when it has data", async () => {
    mockRun.mockResolvedValueOnce({
      version: 1,
      ignore_scenes: [
        {
          endpoint: "https://e/graphql",
          id: "s1",
          snapshot: '{"title":"server"}',
          created_at: 1,
        },
      ],
      ignore_performers: [],
      followed: [
        {
          endpoint: "https://e/graphql",
          id: "p1",
          meta: '{"name":"A","endpoint":"https://E/graphql"}',
          created_at: 2,
        },
      ],
      read_marks: { "https://e/graphql:s2": 3 },
      prefs: { discover: '{"recentDays":7}', notify: "0" },
    });

    const store = await freshStore();
    await store.whenStoreReady();

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("SDR:dp:ignore.v1") ?? "")).toEqual({
      scenes: { "https://e/graphql:s1": { title: "server" } },
      performers: {},
      trimmed: 0,
    });
    expect(JSON.parse(localStorage.getItem("SDR:dp:follow.v1") ?? "")).toEqual({
      performers: {
        p1: {
          name: "A",
          endpoint: "https://E/graphql",
          stashId: "p1",
        },
      },
    });
    expect(JSON.parse(localStorage.getItem("SDR:dp:read.v1") ?? "")).toEqual({
      marks: { "https://e/graphql:s2": 3 },
    });
    expect(localStorage.getItem("SDR:dp:prefs")).toBe('{"recentDays":7}');
    expect(localStorage.getItem("SDR:dp:notify")).toBe("0");
  });

  it("stays on localStorage when the backend is unavailable", async () => {
    mockRun.mockRejectedValueOnce(new Error("exec: python not found"));
    localStorage.setItem("SDR:dp:prefs", '{"recentDays":30}');

    const store = await freshStore();
    await store.whenStoreReady();
    store.storeBridge.readMark("e:1", 1);
    await sleep(80);

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("SDR:dp:prefs")).toBe('{"recentDays":30}');
  });
});

describe("write-through", () => {
  it("sends follow, read, prefs and notify ops in one patch", async () => {
    mockRun.mockResolvedValueOnce(EMPTY);
    const store = await freshStore();
    await store.whenStoreReady();
    mockRun.mockClear();
    mockRun.mockResolvedValue({ applied: 5, errors: [] });

    store.storeBridge.followSet({
      stashId: "P1",
      endpoint: "https://E/graphql",
      name: "A",
      addedAt: 5,
    });
    store.storeBridge.followDel("https://E/graphql", "P1");
    store.storeBridge.readMark("E:1", 9);
    store.storeBridge.prefs('{"a":1}');
    store.storeBridge.notify("0");
    await sleep(80);

    const patch = mockRun.mock.calls[0]?.[0] as {
      payload: { ops: Array<Record<string, unknown>> };
    };
    expect(patch.payload.ops).toEqual([
      {
        op: "follow.set",
        endpoint: "https://e/graphql",
        id: "p1",
        meta: JSON.stringify({
          name: "A",
          image: null,
          localId: null,
          addedAt: 5,
          endpoint: "https://E/graphql",
        }),
        created_at: 5,
      },
      { op: "follow.del", endpoint: "https://e/graphql", id: "p1" },
      { op: "read.set", key: "e:1", at: 9 },
      { op: "pref.set", key: "discover", value: '{"a":1}' },
      { op: "pref.set", key: "notify", value: "0" },
    ]);
  });

  it("mirrors one ignore decision as one op, and its removal as a delete", async () => {
    mockRun.mockResolvedValueOnce(EMPTY);
    const store = await freshStore();
    const ignore = await import("../../src/stores/ignore");
    await store.whenStoreReady();
    store.installStoreSync();
    mockRun.mockClear();
    mockRun.mockResolvedValue({ applied: 1, errors: [] });

    const result = ignore.ignoreScene({
      endpoint: "https://e/graphql",
      scene: { id: "S1", title: "T" },
    });
    expect(result.ok).toBe(true);
    await sleep(80);

    const first = mockRun.mock.calls[0]?.[0] as {
      payload: { ops: Array<Record<string, unknown>> };
    };
    expect(first.payload.ops).toHaveLength(1);
    expect(first.payload.ops[0]).toMatchObject({
      op: "ignore_scene.set",
      endpoint: "https://e/graphql",
      id: "s1",
    });

    const key = String(first.payload.ops[0]?.id ?? "");
    expect(key).toBe("s1");
    ignore.ignoreRemove("scenes", "https://e/graphql:s1");
    await sleep(80);

    const second = mockRun.mock.calls[1]?.[0] as {
      payload: { ops: Array<Record<string, unknown>> };
    };
    expect(second.payload.ops).toEqual([
      {
        op: "ignore_scene.del",
        endpoint: "https://e/graphql",
        id: "s1",
      },
    ]);
  });
});
