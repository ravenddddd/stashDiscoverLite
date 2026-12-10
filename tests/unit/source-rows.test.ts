import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSourceRows,
  getStashBoxes,
  refreshSource,
  resetStashBoxesCache,
} from "@/data/source-rows";

const ops = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: ops.run,
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    ops.run(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));
const mockRunPluginOp = ops.run;

function row(
  endpoint: string,
  name: string,
  status = "ok",
  enabled = true
): Record<string, unknown> {
  return {
    endpoint,
    name,
    listed: true,
    enabled,
    status,
    version: "v0.10.3",
    build_type: "OFFICIAL",
  };
}

beforeEach(() => {
  mockRunPluginOp.mockReset();
  resetStashBoxesCache();
});

describe("getSourceRows", () => {
  it("reads the backend's list once and caches it", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row("https://stashdb.org/graphql", "StashDB")],
    });

    const first = await getSourceRows();
    const second = await getSourceRows();

    expect(first).toEqual(second);
    expect(mockRunPluginOp).toHaveBeenCalledTimes(1);
    expect(mockRunPluginOp.mock.calls[0]?.[0]).toMatchObject({
      op: "sources.list",
      payload: { probe: false, force: false },
    });

    resetStashBoxesCache();
    await getSourceRows();
    expect(mockRunPluginOp).toHaveBeenCalledTimes(2);
  });

  it("asks for a fresh probe instead of reusing the cached answer", async () => {
    mockRunPluginOp.mockResolvedValue({ boxes: [] });
    await getSourceRows();
    await getSourceRows({ probe: true });
    expect(mockRunPluginOp).toHaveBeenCalledTimes(2);
    expect(mockRunPluginOp.mock.calls[1]?.[0]).toMatchObject({
      payload: { probe: true, force: false },
    });
  });

  it("re-checks one source or all of them on demand", async () => {
    mockRunPluginOp.mockResolvedValue({ boxes: [] });
    await refreshSource();
    expect(mockRunPluginOp.mock.calls[0]?.[0]).toMatchObject({
      payload: { probe: true, force: true },
    });

    await refreshSource("https://stashdb.org/graphql");
    expect(mockRunPluginOp.mock.calls[1]?.[0]).toMatchObject({
      payload: {
        probe: true,
        force: true,
        endpoint: "https://stashdb.org/graphql",
      },
    });
  });

  it("drops a failed read from the cache", async () => {
    mockRunPluginOp.mockRejectedValueOnce(new Error("no python"));
    await expect(getSourceRows()).rejects.toThrow("no python");
    mockRunPluginOp.mockResolvedValue({ boxes: [] });
    await expect(getSourceRows()).resolves.toEqual([]);
    expect(mockRunPluginOp).toHaveBeenCalledTimes(2);
  });
});

describe("getStashBoxes", () => {
  it("returns the supported boxes and their names", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [
        row("https://stashdb.org/graphql", "StashDB"),
        row("https://javstash.org/graphql", "JavStash", "error"),
        row("https://theporndb.net/graphql", "TPDB", "unsupported", false),
      ],
    });

    await expect(getStashBoxes()).resolves.toEqual([
      { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
    ]);
  });

  it("treats an empty answer as no boxes", async () => {
    mockRunPluginOp.mockResolvedValue({});
    await expect(getStashBoxes()).resolves.toEqual([]);
  });
});
