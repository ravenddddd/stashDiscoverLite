// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const runPluginOp = vi.fn();

vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve({ imageCacheMb: "512" }),
}));

type Cache = typeof import("@/lib/image-cache");

async function load(): Promise<Cache> {
  vi.resetModules();
  return await import("@/lib/image-cache");
}

const ASSET = "/plugin/stashDiscover-ravend/assets/";

beforeEach(() => {
  runPluginOp.mockReset();
});

describe("the local image cache", () => {
  it("is seeded from catalog rows without an op", async () => {
    const cache = await load();
    cache.noteImage("https://box/a.jpg", "cache/a.jpg");
    expect(cache.localImage("https://box/a.jpg")).toBe(`${ASSET}cache/a.jpg`);
    expect(runPluginOp).not.toHaveBeenCalled();
  });

  it("prefetches in batches and records the local paths", async () => {
    runPluginOp.mockResolvedValue({
      files: {
        "https://box/a.jpg": "cache/a.jpg",
        "https://box/b.jpg": "cache/b.jpg",
      },
      errors: {},
    });
    const cache = await load();

    cache.prefetchImages(["https://box/a.jpg", "https://box/b.jpg", "  "]);

    await vi.waitFor(() =>
      expect(cache.localImage("https://box/b.jpg")).toBe(`${ASSET}cache/b.jpg`)
    );
    expect(runPluginOp).toHaveBeenCalledTimes(1);
    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "image",
      op: "image.ensure",
      payload: {
        urls: ["https://box/a.jpg", "https://box/b.jpg"],
        cache_mb: 512,
      },
    });
  });

  it("skips URLs it already has or has queued", async () => {
    runPluginOp.mockResolvedValue({
      files: { "https://box/b.jpg": "cache/b.jpg" },
      errors: {},
    });
    const cache = await load();
    cache.noteImage("https://box/a.jpg", "cache/a.jpg");

    cache.prefetchImages(["https://box/a.jpg", "https://box/b.jpg"]);
    cache.prefetchImages(["https://box/b.jpg"]);

    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(1));
    expect(cache.localImage("https://box/b.jpg")).toBe(`${ASSET}cache/b.jpg`);
    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "image",
      op: "image.ensure",
      payload: { urls: ["https://box/b.jpg"], cache_mb: 512 },
    });
  });

  it("keeps going when an op fails", async () => {
    runPluginOp
      .mockRejectedValueOnce(new Error("no backend"))
      .mockResolvedValueOnce({
        files: { "https://box/c.jpg": "cache/c.jpg" },
        errors: {},
      });
    const cache = await load();

    cache.prefetchImages(["https://box/a.jpg"]);
    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(1));
    cache.prefetchImages(["https://box/c.jpg"]);

    await vi.waitFor(() =>
      expect(cache.localImage("https://box/c.jpg")).toBe(`${ASSET}cache/c.jpg`)
    );
  });

  it("drains the missing-image sweep", async () => {
    runPluginOp
      .mockResolvedValueOnce({
        files: { "https://box/a.jpg": "cache/a.jpg" },
        errors: {},
        remaining: 1,
      })
      .mockResolvedValueOnce({
        files: { "https://box/b.jpg": "cache/b.jpg" },
        errors: {},
        remaining: 0,
      });
    const cache = await load();

    const result = await cache.cacheMissingImages();

    expect(result).toEqual({ cached: 2, failed: 0 });
    expect(runPluginOp).toHaveBeenCalledTimes(2);
    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "image",
      op: "image.ensure",
      payload: { missing: true, cache_mb: 512 },
    });
    expect(cache.localImage("https://box/b.jpg")).toBe(`${ASSET}cache/b.jpg`);
  });

  it("runs the reconcile sweep once per window", async () => {
    runPluginOp.mockResolvedValue({ rows: 0, files: 0 });
    const cache = await load();

    cache.reconcileImages();
    cache.reconcileImages();

    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(1));
    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "image",
      op: "image.reconcile",
      payload: {},
    });
  });
});
