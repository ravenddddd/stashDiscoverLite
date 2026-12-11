// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const runPluginOp = vi.fn();

vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    runPluginOp(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));

// Mutable so a test can change the budget the way the settings page does.
const settings = vi.hoisted(() => ({
  imageCacheMb: "512" as string | undefined,
  imageCacheEnabled: true as boolean | undefined,
  shotsCacheMb: "512" as string | undefined,
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () =>
    Promise.resolve({
      imageCacheMb: settings.imageCacheMb,
      imageCacheEnabled: settings.imageCacheEnabled,
      shotsCacheMb: settings.shotsCacheMb,
    }),
  readPluginSettingsOrEmpty: () =>
    Promise.resolve({
      imageCacheMb: settings.imageCacheMb,
      imageCacheEnabled: settings.imageCacheEnabled,
      shotsCacheMb: settings.shotsCacheMb,
    }),
}));

type Cache = typeof import("@/lib/image-cache");

async function load(): Promise<Cache> {
  vi.resetModules();
  return await import("@/lib/image-cache");
}

const ASSET = "/plugin/stashDiscoverLite/assets/";

beforeEach(() => {
  runPluginOp.mockReset();
  settings.imageCacheMb = "512";
  settings.imageCacheEnabled = true;
  settings.shotsCacheMb = "512";
});

describe("the local image cache", () => {
  it("is seeded from catalog rows without an op", async () => {
    const cache = await load();
    cache.noteImage("https://box/a.jpg", "cache/a.jpg");
    expect(cache.localImage("https://box/a.jpg")).toBe(`${ASSET}cache/a.jpg`);
    expect(runPluginOp).not.toHaveBeenCalled();
  });

  it("does not queue a plugin asset as a source image", async () => {
    const cache = await load();
    cache.prefetchImages(["/scene/9/screenshot?t=5"]);
    await Promise.resolve();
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
        limit: 20,
        cache_mb: 512,
        enabled: true,
      },
    });
  });

  it("asks for the server's full batch: 20 per process", async () => {
    runPluginOp.mockResolvedValue({ files: {}, errors: {} });
    const cache = await load();
    const urls = Array.from(
      { length: 25 },
      (_, index) => `https://box/${index}.jpg`
    );

    cache.prefetchImages(urls);

    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(2));
    const [first, second] = runPluginOp.mock.calls.map(
      (call) => (call[0] as { payload: { urls: string[] } }).payload.urls
    );
    expect(first).toHaveLength(20);
    expect(second).toHaveLength(5);
  });

  it("passes a budget changed on the settings page, without a reload", async () => {
    runPluginOp.mockResolvedValue({ files: {}, errors: {} });
    const cache = await load();

    cache.prefetchImages(["https://box/a.jpg"]);
    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(1));

    settings.imageCacheMb = "256";
    cache.prefetchImages(["https://box/b.jpg"]);
    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalledTimes(2));

    expect(
      (runPluginOp.mock.calls[1]?.[0] as { payload: { cache_mb: number } })
        .payload.cache_mb
    ).toBe(256);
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
      payload: {
        urls: ["https://box/b.jpg"],
        limit: 20,
        cache_mb: 512,
        enabled: true,
      },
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

  it("downloads a probe's shots into the shot pool and records them", async () => {
    runPluginOp.mockResolvedValue({
      files: { "https://box/a.jpg": "cache/shots/a.jpg" },
      errors: {},
    });
    const cache = await load();

    await cache.ensureShotImages(["https://box/a.jpg", "https://box/b.jpg"]);

    expect(cache.localImage("https://box/a.jpg")).toBe(
      `${ASSET}cache/shots/a.jpg`
    );
    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "store",
      op: "shots.cache",
      payload: {
        urls: ["https://box/a.jpg", "https://box/b.jpg"],
        cache_mb: 512,
      },
    });
  });

  it("splits a probe over the shot pool's 20-URL batch", async () => {
    runPluginOp.mockResolvedValue({ files: {}, errors: {} });
    const cache = await load();
    const urls = Array.from(
      { length: 25 },
      (_, index) => `https://box/${index}.jpg`
    );

    await cache.ensureShotImages(urls);

    expect(runPluginOp).toHaveBeenCalledTimes(2);
    const first = runPluginOp.mock.calls[0]?.[0] as {
      payload: { urls: string[] };
    };
    expect(first.payload.urls).toHaveLength(20);
  });

  it("passes the shot pool's own budget", async () => {
    settings.shotsCacheMb = "256";
    runPluginOp.mockResolvedValue({ files: {}, errors: {} });
    const cache = await load();

    await cache.ensureShotImages(["https://box/a.jpg"]);

    const call = runPluginOp.mock.calls[0]?.[0] as {
      payload: { cache_mb: number };
    };
    expect(call.payload.cache_mb).toBe(256);
  });

  it("queues nothing when the cache is switched off", async () => {
    const cache = await load();
    cache.setImageCacheEnabled(false);
    cache.prefetchImages(["https://box/a.jpg"]);
    await Promise.resolve();
    expect(runPluginOp).not.toHaveBeenCalled();
    expect(cache.localImage("https://box/a.jpg")).toBeUndefined();
  });

  it("tells the backend whether the cache is on", async () => {
    runPluginOp.mockResolvedValue({ files: {}, errors: {} });
    const cache = await load();
    cache.setImageCacheEnabled(true);
    cache.prefetchImages(["https://box/a.jpg"]);
    await vi.waitFor(() => expect(runPluginOp).toHaveBeenCalled());
    const call = runPluginOp.mock.calls[0]?.[0] as {
      payload?: { enabled?: boolean };
    };
    expect(call.payload?.enabled).toBe(true);
  });
});
