// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import {
  clearNativeMessages,
  installNativeMessages,
} from "./helpers/native-messages";
import { MediaCachePool } from "@/features/settings/cache/media-cache";

const stats = vi.hoisted(() => ({
  value: {
    shots: {
      files: 10,
      bytes: 2 * 1024 * 1024,
      avg_bytes: 200 * 1024,
      failed: 1,
      budget_bytes: 512 * 1024 * 1024,
      fetched_day: 2,
      fetched_bytes_day: 4 * 1024 * 1024,
      accessed_day: 3,
      oldest_access: Date.now() - 86400000,
      newest_fetch: Date.now(),
    },
    trailers: {
      files: 2,
      bytes: 40 * 1024 * 1024,
      avg_bytes: 20 * 1024 * 1024,
      failed: 0,
      budget_bytes: 2048 * 1024 * 1024,
      fetched_day: 1,
      fetched_bytes_day: 40 * 1024 * 1024,
      accessed_day: 2,
      oldest_access: Date.now() - 86400000,
      newest_fetch: Date.now(),
    },
  } as unknown,
  pending: false,
}));

vi.mock("@/api/stats", () => ({
  readMediaStats: () =>
    stats.pending ? new Promise(() => undefined) : Promise.resolve(stats.value),
}));

const config = vi.hoisted(() => ({
  settings: { shotsCacheMb: 512, trailersCacheMb: 2048 } as Record<
    string,
    unknown
  >,
  write: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve(config.settings),
  writePluginSetting: (...args: unknown[]) => config.write(...args),
}));

const clearDatabase = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => Promise.resolve({ what: "shots", removed: 0 }))
);
vi.mock("@/api/maintenance", () => ({ clearDatabase }));

beforeEach(() => {
  setLocale("");
  installNativeMessages();
  stats.pending = false;
  config.settings = { shotsCacheMb: 512, trailersCacheMb: 2048 };
  config.write.mockClear();
  clearDatabase.mockClear();
});

afterEach(() => {
  clearNativeMessages();
  cleanup();
});

async function mount(pool: "shots" | "trailers"): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(MediaCachePool, {
        pool,
        tick: 0,
        refresh: () => {},
      })
    ).container;
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

describe("MediaCachePool", () => {
  it("draws the shot pool against its own budget", async () => {
    const text = (await mount("shots")).textContent ?? "";
    expect(text).toContain("2.0 MB");
    expect(text).toContain("512.0 MB");
    expect(text).not.toContain("40.0 MB");
  });

  it("draws Stash's loading indicator while the ledger is still read", async () => {
    stats.pending = true;
    const container = await mount("shots");
    // The same panel the page's lists show, not a bare ellipsis.
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(container.querySelector(".spinner-border")).not.toBeNull();
    expect(container.textContent ?? "").toContain("Loading");
  });

  it("draws the trailer pool against its own budget", async () => {
    const text = (await mount("trailers")).textContent ?? "";
    expect(text).toContain("40.0 MB");
    expect(text).toContain("2.0 GB");
    expect(text).not.toContain("512.0 MB");
  });

  it("edits the pool's own budget setting", async () => {
    const shots = await mount("shots");
    const shotsInput = shots.querySelector(
      "input[type=number]"
    ) as HTMLInputElement | null;
    expect(shotsInput).not.toBeNull();
    fireEvent.change(shotsInput as HTMLInputElement, {
      target: { value: "256" },
    });
    fireEvent.blur(shotsInput as HTMLInputElement);
    await act(async () => {
      await Promise.resolve();
    });
    expect(config.write).toHaveBeenCalledWith("shotsCacheMb", 256);

    const trailers = await mount("trailers");
    const trailersInput = trailers.querySelector(
      "input[type=number]"
    ) as HTMLInputElement | null;
    fireEvent.change(trailersInput as HTMLInputElement, {
      target: { value: "1024" },
    });
    fireEvent.blur(trailersInput as HTMLInputElement);
    await act(async () => {
      await Promise.resolve();
    });
    expect(config.write).toHaveBeenCalledWith("trailersCacheMb", 1024);
  });

  it("clears only the pool the tab shows", async () => {
    const container = await mount("trailers");
    const find = (label: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll("button")].find(
        (node) => (node.textContent || "").trim() === label
      ) as HTMLButtonElement | undefined;

    fireEvent.click(find("Clear") as HTMLButtonElement);
    expect(clearDatabase).not.toHaveBeenCalled();
    fireEvent.click(find("Confirm") as HTMLButtonElement);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(clearDatabase).toHaveBeenCalledWith({ what: "trailers" });
  });
});
