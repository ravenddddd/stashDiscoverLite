// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostWithPort } from "@/lib/box-url";

const api = vi.hoisted(() => ({ linkedPerformers: vi.fn() }));
vi.mock("@/api/performers", () => ({
  linkedPerformers: (...args: unknown[]) => api.linkedPerformers(...args),
}));

import {
  invalidateLocalMemos,
  loadLinkedPerformers,
  resolveSource,
} from "@/features/discover/data/source";

const boxes = [
  { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
  { name: "JavStash", endpoint: "https://javstash.org/graphql" },
];

beforeEach(() => {
  localStorage.clear();
  invalidateLocalMemos();
  api.linkedPerformers.mockReset();
  api.linkedPerformers.mockResolvedValue([]);
});

describe("hostWithPort", () => {
  it("takes the host, and degrades to the string", () => {
    expect(hostWithPort("https://stashdb.org/graphql")).toBe("stashdb.org");
    expect(hostWithPort("not a url")).toBe("not a url");
    expect(hostWithPort("")).toBe("");
  });
});

describe("resolveSource", () => {
  const order = (endpoint: string) => ({
    sources: JSON.stringify([{ endpoint, enabled: true }]),
  });

  it("reads the settings' order", () => {
    expect(resolveSource(boxes, order("https://javstash.org/graphql"))).toEqual(
      {
        name: "JavStash",
        endpoint: "https://javstash.org/graphql",
        host: "javstash.org",
      }
    );
  });

  it("moves the caller's pick to the front", () => {
    const both = {
      sources: JSON.stringify([
        { endpoint: "https://stashdb.org/graphql", enabled: true },
        { endpoint: "https://javstash.org/graphql", enabled: true },
      ]),
    };
    expect(
      resolveSource(boxes, both, "https://javstash.org/graphql")?.endpoint
    ).toBe("https://javstash.org/graphql");
  });

  it("falls back to the first box, and to nothing", () => {
    expect(resolveSource(boxes, null)?.endpoint).toBe(
      "https://stashdb.org/graphql"
    );
    expect(resolveSource([], null)).toBeNull();
  });
});

describe("local queries", () => {
  it("maps the backend's rows", async () => {
    api.linkedPerformers.mockResolvedValue([
      {
        local_id: "1",
        stash_id: "s1",
        endpoint: "https://javstash.org/graphql",
        name: "Yua",
        image: "/p1.jpg",
        favorite: true,
        scene_count: 2,
        gender: "FEMALE",
        birth_date: "1990-01-01",
        country: "JP",
        state: "subscribed",
      },
    ]);

    const linked = await loadLinkedPerformers(["https://javstash.org/graphql"]);

    expect(api.linkedPerformers).toHaveBeenCalledWith([
      "https://javstash.org/graphql",
    ]);
    expect(linked).toEqual([
      {
        localId: "1",
        stashId: "s1",
        endpoint: "https://javstash.org/graphql",
        name: "Yua",
        image: "/p1.jpg",
        favorite: true,
        sceneCount: 2,
        gender: "FEMALE",
        birthDate: "1990-01-01",
        country: "JP",
        state: "subscribed",
      },
    ]);
  });

  it("asks for every link when it is asked for all sources", async () => {
    await loadLinkedPerformers(null);
    expect(api.linkedPerformers).toHaveBeenCalledWith(null);
  });

  it("memoises per source until invalidation", async () => {
    await loadLinkedPerformers(["https://javstash.org/graphql"]);
    await loadLinkedPerformers(["https://javstash.org/graphql"]);
    expect(api.linkedPerformers).toHaveBeenCalledTimes(1);

    invalidateLocalMemos();
    await loadLinkedPerformers(["https://javstash.org/graphql"]);
    expect(api.linkedPerformers).toHaveBeenCalledTimes(2);
  });
});
