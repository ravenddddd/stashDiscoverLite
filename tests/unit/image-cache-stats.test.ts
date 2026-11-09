// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { ImageCacheSection } from "@/discover/views/image-cache-stats";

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

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve({ imageCacheMb: 128 }),
}));

beforeEach(() => {
  setLocale("");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(ImageCacheSection)).container;
    // The settings read, then the stats read, each a microtask.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

describe("ImageCacheSection", () => {
  it("shows the ledger against the configured budget", async () => {
    const container = await mount();
    const values = [...container.querySelectorAll(".sdr-stat b")].map(
      (node) => node.textContent
    );
    expect(values).toContain("12");
    expect(values).toContain("1.0 MB / 128.0 MB");
    expect(values).toContain("40");
    expect(values).toContain("2");
  });

  it("draws the usage bar at the used share", async () => {
    const container = await mount();
    const bar = container.querySelector(".sdr-cache-bar > span") as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.style.width).toBe("1%");
    expect(container.textContent).toContain("1%");
  });
});
