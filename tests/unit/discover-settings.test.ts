// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { installReactDom } from "./helpers/react-dom";
import { resetPluginSettingsCache } from "@/config/plugin-settings";
import { setPageActions } from "@/features/discover/context";
import { pageState } from "@/features/discover/state";
import { SettingsView } from "@/features/discover/views/settings";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetPluginSettingsCache();
  pageState.d = {};
  pageState.err = {};
  pageState.boxes = [];
  installReactDom();
  setPageActions({
    render: vi.fn(),
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

function render(): HTMLElement {
  return renderTree(React.createElement(SettingsView)).container;
}

/** The plugin settings the page reads (Stash's `configuration.plugins` map). */
function stubSettings(settings: Record<string, unknown>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      json: async () => ({
        data: {
          configuration: {
            plugins: { "stashDiscover-ravend": settings },
          },
        },
      }),
    }))
  );
}

/** Renders and lets the settings read settle. */
async function renderLoaded(): Promise<HTMLElement> {
  let content: HTMLElement | null = null;
  await act(async () => {
    content = render();
    await Promise.resolve();
    await Promise.resolve();
  });
  return content as unknown as HTMLElement;
}

describe("renderSettings", () => {
  it("renders every section with catalog labels", () => {
    const content = render();
    const text = content.textContent || "";
    expect(text).toContain("Plugin settings");
    expect(text).toContain("Jackett and downloader");
    expect(text).toContain("Background sync");
    // The module labels come from the catalog, not from a missing `en` field.
    expect(text).toContain("Sync now");
    expect(text).toContain("Scan all subscriptions");
  });

  it("keeps the integration fields hidden while their switch is off", async () => {
    const content = await renderLoaded();
    const headings = [...content.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings).toContain("Jackett");
    expect(headings).toContain("Downloader");
    // Nothing configured: both start off, and the fields follow the switches.
    expect(headings).not.toContain("Jackett URL");
    expect(headings).not.toContain("Downloader URL");
  });

  it("offers the downloader type as a select, not free text", async () => {
    // Configured: the downloader switch defaults to on and its rows appear.
    stubSettings({ downloaderUrl: "http://qb:8080" });
    const content = await renderLoaded();
    const downloader = [...content.querySelectorAll("select")].find((node) =>
      node.textContent?.includes("qBittorrent")
    );
    expect(downloader).toBeDefined();
    expect(downloader?.querySelectorAll("option")).toHaveLength(1);
  });
});
