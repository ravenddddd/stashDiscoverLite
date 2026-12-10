import { beforeEach, describe, expect, it, vi } from "vitest";

const ops = vi.hoisted(() => ({
  run: vi.fn(async (_args: unknown) => ({ indexers: [] as unknown[] })),
}));

vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (args: unknown) => ops.run(args),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    ops.run(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));

import { indexerSites, resetIndexerSites } from "@/api/indexers";

beforeEach(() => {
  resetIndexerSites();
  ops.run.mockReset();
  ops.run.mockResolvedValue({ indexers: [{ id: "nyaasi", name: "Nyaa" }] });
});

describe("the site list cache", () => {
  it("keeps one answer per provider", async () => {
    const jackett = await indexerSites("jackett");
    const again = await indexerSites("jackett");
    const prowlarr = await indexerSites("prowlarr");

    expect(again).toBe(jackett);
    expect(prowlarr).toEqual(jackett);
    // Same payload, but a provider switch asks the backend again.
    expect(ops.run).toHaveBeenCalledTimes(2);
  });

  it("does not keep an empty answer", async () => {
    ops.run.mockResolvedValue({ indexers: [] });
    expect(await indexerSites("jackett")).toEqual([]);
    ops.run.mockResolvedValue({ indexers: [{ id: "a", name: "A" }] });
    expect(await indexerSites("jackett")).toEqual([{ id: "a", name: "A" }]);
    expect(ops.run).toHaveBeenCalledTimes(2);
  });
});
