import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSourceRows,
  getStashBoxes,
  refreshSource,
  resetStashBoxesCache,
  useStashBoxes,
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

const STASHDB = "https://stashdb.org/graphql";
const JAVSTASH = "https://javstash.org/graphql";
const STASHDB_BOX = { name: "StashDB", endpoint: STASHDB };
const JAVSTASH_BOX = { name: "JavStash", endpoint: JAVSTASH };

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
        row(STASHDB, "StashDB"),
        row(JAVSTASH, "JavStash", "error"),
        row("https://theporndb.net/graphql", "TPDB", "unsupported", false),
      ],
    });

    await expect(getStashBoxes()).resolves.toEqual([STASHDB_BOX]);
  });

  it("treats an empty answer as no boxes", async () => {
    mockRunPluginOp.mockResolvedValue({});
    await expect(getStashBoxes()).resolves.toEqual([]);
  });

  it("shares one read, caches the boxes and notifies subscribers", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB")],
    });
    let announced: unknown = null;
    const stop = useStashBoxes.subscribe((state) => {
      announced = state.boxes;
    });
    const first = getStashBoxes();
    const second = getStashBoxes();
    expect(second).toBe(first);
    await expect(first).resolves.toEqual([STASHDB_BOX]);
    expect(mockRunPluginOp).toHaveBeenCalledTimes(1);
    expect(useStashBoxes.getState().boxes).toEqual([STASHDB_BOX]);
    expect(announced).toEqual([STASHDB_BOX]);
    await expect(getStashBoxes()).resolves.toEqual([STASHDB_BOX]);
    expect(mockRunPluginOp).toHaveBeenCalledTimes(1);
    stop();
  });

  it("republishes the boxes after a manual source re-check", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB")],
    });
    await getStashBoxes();
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB"), row(JAVSTASH, "JavStash")],
    });
    await refreshSource();
    await expect(getStashBoxes()).resolves.toEqual([STASHDB_BOX, JAVSTASH_BOX]);
    expect(mockRunPluginOp).toHaveBeenCalledTimes(2);
  });

  it("republishes boxes from any probed read", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB"), row(JAVSTASH, "JavStash")],
    });
    await getSourceRows({ probe: true, force: true });
    expect(useStashBoxes.getState().boxes).toEqual([STASHDB_BOX, JAVSTASH_BOX]);
  });

  it("publishes boxes from a cached read and skips an unchanged list", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB")],
    });
    await getSourceRows();
    expect(useStashBoxes.getState().boxes).toEqual([STASHDB_BOX]);
    let notified = 0;
    const stop = useStashBoxes.subscribe(() => {
      notified += 1;
    });
    await getSourceRows({ probe: true, force: true });
    expect(notified).toBe(0);
    stop();
  });

  it("clears the boxes when its cache is reset", async () => {
    mockRunPluginOp.mockResolvedValue({
      boxes: [row(STASHDB, "StashDB")],
    });
    await getStashBoxes();
    let notified = 0;
    const stop = useStashBoxes.subscribe(() => {
      notified += 1;
    });
    resetStashBoxesCache();
    expect(useStashBoxes.getState().boxes).toBeNull();
    expect(notified).toBe(1);
    stop();
  });
});
