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
import { MediaCacheSection } from "@/features/settings/media-cache";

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
}));

vi.mock("@/api/stats", () => ({
  readMediaStats: () => Promise.resolve(stats.value),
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
  config.settings = { shotsCacheMb: 512, trailersCacheMb: 2048 };
  config.write.mockClear();
  clearDatabase.mockClear();
});

afterEach(() => {
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(MediaCacheSection)).container;
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

describe("MediaCacheSection", () => {
  it("draws both pools against their own budgets", async () => {
    const container = await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Shot cache");
    expect(text).toContain("Trailer cache");
    expect(text).toContain("2.0 MB");
    expect(text).toContain("40.0 MB");
    expect(text).toContain("512.0 MB");
    expect(text).toContain("2.0 GB");
  });

  it("edits each budget through its own setting", async () => {
    const container = await mount();
    const inputs = [
      ...container.querySelectorAll("input[type=number]"),
    ] as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    const shotsInput = inputs[0] as HTMLInputElement;
    const trailersInput = inputs[1] as HTMLInputElement;

    fireEvent.change(shotsInput, { target: { value: "256" } });
    fireEvent.blur(shotsInput);
    await act(async () => {
      await Promise.resolve();
    });
    expect(config.write).toHaveBeenCalledWith("shotsCacheMb", 256);

    fireEvent.change(trailersInput, { target: { value: "1024" } });
    fireEvent.blur(trailersInput);
    await act(async () => {
      await Promise.resolve();
    });
    expect(config.write).toHaveBeenCalledWith("trailersCacheMb", 1024);
  });

  it("clears one pool at a time", async () => {
    const container = await mount();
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
    expect(clearDatabase).toHaveBeenCalledWith({ what: "shots" });
  });
});
