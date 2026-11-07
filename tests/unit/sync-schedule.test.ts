// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runCatalogSync: vi.fn(),
  getPluginSettings: vi.fn(),
}));

vi.mock("@/sync/catalog-sync", () => ({
  runCatalogSync: mocks.runCatalogSync,
}));
vi.mock("@/config/settings", () => ({
  getPluginSettings: mocks.getPluginSettings,
}));

import {
  resetSyncScheduler,
  startSyncScheduler,
  syncOnPageOpen,
  syncOnce,
} from "@/sync/schedule";

const MINUTE = 60_000;

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

/** Let a fire-and-forget pass settle; it awaits settings, then the crawl. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

/** Let the interval's async tick settle. */
async function tick(): Promise<void> {
  await vi.advanceTimersByTimeAsync(60_000);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetSyncScheduler();
  mocks.runCatalogSync.mockResolvedValue({
    targets: 0,
    pages: 0,
    upserted: 0,
    errors: [],
  });
  mocks.getPluginSettings.mockResolvedValue({});
  setVisibility("visible");
});

afterEach(() => {
  resetSyncScheduler();
  vi.useRealTimers();
});

describe("syncOnce", () => {
  it("runs one bounded pass with the configured page budget", async () => {
    mocks.getPluginSettings.mockResolvedValue({ syncPagesPerPass: 5 });
    await syncOnce("test");
    expect(mocks.runCatalogSync).toHaveBeenCalledWith({ maxPages: 5 });
  });

  it("defaults the budget and clamps it", async () => {
    await syncOnce("test");
    expect(mocks.runCatalogSync).toHaveBeenCalledWith({ maxPages: 20 });
    mocks.runCatalogSync.mockClear();
    mocks.getPluginSettings.mockResolvedValue({ syncPagesPerPass: 9999 });
    await syncOnce("test");
    expect(mocks.runCatalogSync).toHaveBeenCalledWith({ maxPages: 200 });
  });

  it("never runs two passes at once", async () => {
    let release: (() => void) | undefined;
    mocks.runCatalogSync.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ targets: 0, pages: 0, upserted: 0, errors: [] });
        })
    );
    const first = syncOnce("one");
    await Promise.resolve();
    await syncOnce("two");
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);
    release?.();
    await first;
  });

  it("survives a failed pass", async () => {
    mocks.runCatalogSync.mockRejectedValue(new Error("boom"));
    await expect(syncOnce("test")).resolves.toBeUndefined();
  });
});

describe("syncOnPageOpen", () => {
  it("runs once and then waits out the cooldown", async () => {
    syncOnPageOpen();
    await flush();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);

    syncOnPageOpen();
    await flush();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(11 * MINUTE);
    syncOnPageOpen();
    await flush();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(2);
  });
});

describe("the interval", () => {
  it("does nothing when the interval is zero", async () => {
    mocks.getPluginSettings.mockResolvedValue({ syncIntervalMinutes: 0 });
    startSyncScheduler();
    await tick();
    expect(mocks.runCatalogSync).not.toHaveBeenCalled();
  });

  it("runs a pass when one is due", async () => {
    mocks.getPluginSettings.mockResolvedValue({ syncIntervalMinutes: 30 });
    startSyncScheduler();
    await tick();
    // `lastRunAt` is only set after a real pass, so the first tick is due.
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);
  });

  it("does not run again before the interval elapses", async () => {
    mocks.getPluginSettings.mockResolvedValue({ syncIntervalMinutes: 30 });
    startSyncScheduler();
    await tick();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);
    await tick();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    await tick();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(2);
  });

  it("skips a hidden tab when idle-only is on", async () => {
    mocks.getPluginSettings.mockResolvedValue({
      syncIntervalMinutes: 30,
      syncIdleOnly: true,
    });
    setVisibility("hidden");
    startSyncScheduler();
    await tick();
    expect(mocks.runCatalogSync).not.toHaveBeenCalled();
  });

  it("crawls a hidden tab when idle-only is off", async () => {
    mocks.getPluginSettings.mockResolvedValue({
      syncIntervalMinutes: 30,
      syncIdleOnly: false,
    });
    setVisibility("hidden");
    startSyncScheduler();
    await tick();
    expect(mocks.runCatalogSync).toHaveBeenCalledTimes(1);
  });
});
