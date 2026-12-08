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
import { writePluginSetting } from "@/config/plugin-settings";
import { ImageCacheBody } from "@/features/settings/cache/image-cache-stats";

vi.mock("@/api/stats", () => {
  const stats = {
    files: 12,
    bytes: 1024 * 1024,
    avg_bytes: 87381,
    failed: 2,
    missing: 40,
    budget_bytes: 128 * 1024 * 1024,
    fetched_day: 3,
    fetched_bytes_day: 500 * 1024,
    accessed_day: 5,
    oldest_access: Date.now() - 3 * 24 * 60 * 60 * 1000,
    newest_fetch: Date.now(),
    by_status: [{ status: "ok", files: 12, bytes: 1024 * 1024 }],
  };
  return {
    readRequestStats: () => Promise.resolve(null),
    readImageStats: () => Promise.resolve(stats),
  };
});

const config = vi.hoisted(() => ({ imageCacheEnabled: true }));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () =>
    Promise.resolve({
      imageCacheMb: 128,
      imageCacheEnabled: config.imageCacheEnabled,
    }),
  writePluginSetting: vi.fn(() => Promise.resolve()),
}));

const clearDatabase = vi.hoisted(() => vi.fn());
vi.mock("@/api/maintenance", () => ({ clearDatabase }));

beforeEach(() => {
  setLocale("");
  installNativeMessages();
  vi.clearAllMocks();
  config.imageCacheEnabled = true;
});

afterEach(() => {
  clearNativeMessages();
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(ImageCacheBody, { tick: 0, refresh: () => {} })
    ).container;
    // The settings read, then the stats read, each a microtask.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

function values(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".sdl-metric-value")].map(
    (node) => node.textContent ?? ""
  );
}

describe("ImageCacheBody", () => {
  it("shows the ledger against the configured budget", async () => {
    const container = await mount();
    const shown = values(container);
    expect(shown).toContain("12");
    expect(shown).toContain("40");
    expect(shown).toContain("2");
    expect(shown).toContain("85 KB");
    expect(shown).toContain("3");
    expect(shown).toContain("500 KB");
    expect(shown).toContain("5");
  });

  it("draws the usage bar at the used share", async () => {
    const container = await mount();
    const bar = container.querySelector(
      ".sdl-cache-usage .progress-bar"
    ) as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.style.width).toBe("1%");
    expect(
      container.querySelector(".sdl-cache-remaining")?.textContent
    ).toContain("1%");
    expect(
      container.querySelector(".sdl-cache-remaining")?.textContent
    ).toContain("127.0 MB");
  });

  it("clears the cache from this card, after a confirming click", async () => {
    clearDatabase.mockResolvedValue({ what: "images", removed: 12 });
    const container = await mount();
    const find = (label: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll("button")].find(
        (node) => (node.textContent || "").trim() === label
      ) as HTMLButtonElement | undefined;

    const clear = find("Clear");
    expect(clear).not.toBeUndefined();
    fireEvent.click(clear as HTMLButtonElement);
    expect(clearDatabase).not.toHaveBeenCalled();
    fireEvent.click(find("Confirm") as HTMLButtonElement);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(clearDatabase).toHaveBeenCalledWith({ what: "images" });
  });

  it("edits the budget in place, and writes the setting the trim reads", async () => {
    const container = await mount();
    const input = container.querySelector(
      "input[type=number]"
    ) as HTMLInputElement;
    expect(input.value).toBe("128");
    // The unit sits after the field; the heading no longer repeats it.
    expect(container.querySelector(".sdl-number-unit")?.textContent).toBe("MB");

    fireEvent.change(input, { target: { value: "256" } });
    fireEvent.blur(input);
    await act(async () => {
      await Promise.resolve();
    });

    expect(writePluginSetting).toHaveBeenCalledWith("imageCacheMb", 256);
  });

  it("writes the cache switch and pauses the backlog when it is off", async () => {
    const container = await mount();
    const toggle = container.querySelector(
      "#sdl-image-cache-enabled"
    ) as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    fireEvent.click(toggle);
    await act(async () => {
      await Promise.resolve();
    });
    expect(writePluginSetting).toHaveBeenCalledWith("imageCacheEnabled", false);

    config.imageCacheEnabled = false;
    const paused = await mount();
    expect(values(paused)).toContain("Paused");
  });
});
