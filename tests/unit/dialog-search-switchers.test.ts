// @vitest-environment jsdom
/**
 * The advanced panel's "this search uses" line: which indexer and downloader
 * the panel is on, and what a switch does. The settings store is a small fake
 * so a write is visible to the panel, like the real store's announce.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  value: null as Record<string, unknown> | null,
  listeners: new Set<() => void>(),
}));
const writes = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const write = async (patch: Record<string, unknown>): Promise<void> => {
    writes.calls.push(patch);
    store.value = { ...(store.value ?? {}), ...patch };
    for (const listener of [...store.listeners]) listener();
  };
  return {
    ...actual,
    pluginSettingsSnapshot: () => store.value,
    subscribePluginSettings: (listener: () => void) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    readPluginSettings: async () => store.value ?? {},
    writePluginSettings: write,
    writePluginSetting: (key: string, value: unknown) =>
      write({ [key]: value }),
  };
});

const ops = vi.hoisted(() => ({
  run: vi.fn(
    async (_args: unknown): Promise<Record<string, unknown>> => ({
      results: [],
      count: 0,
    })
  ),
}));
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (args: unknown) => ops.run(args),
  pluginErrorCode: () => null,
  pluginErrorMessage: (error: unknown) =>
    String((error as { message?: string })?.message ?? error),
}));

import { resetIndexerCaps } from "@/api/caps";
import { resetIndexerSites } from "@/api/indexers";
import {
  openDialogSearch,
  requestDialogSearch,
  resetDialogSearch,
} from "@/features/dialog/search/state";
import { SearchPanel } from "@/features/dialog/search/panel";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/ui/toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/toast")>()),
  toast,
}));

const BASE = {
  indexerType: "jackett",
  indexerEnabled: true,
  jackettUrl: "http://j:9117/api/v2.0/indexers/all/results/torznab",
  jackettApiKey: "k",
  prowlarrUrl: "http://p:9696",
  prowlarrApiKey: "",
  downloaderType: "qbittorrent",
  downloaderEnabled: true,
  qbittorrentUrl: "http://q:8080",
  transmissionUrl: "http://t:9091",
};

function settle(): Promise<void> {
  return act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

async function mount(): Promise<void> {
  render(React.createElement(SearchPanel, null));
  await act(async () => {
    openDialogSearch({}, { code: "ABC-001" });
    requestDialogSearch();
  });
  await settle();
  const advanced = document.querySelector<HTMLElement>(
    '[aria-label="Advanced"]'
  );
  expect(advanced).not.toBeNull();
  await act(async () => {
    advanced?.click();
  });
  await settle();
}

function usage(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".sdl-adv-usage");
}

function pick(label: string): void {
  const item = [...(usage()?.querySelectorAll(".dropdown-item") ?? [])].find(
    (node) => node.textContent?.startsWith(label)
  );
  if (!item) throw new Error(`No switcher item "${label}"`);
  act(() => (item as HTMLElement).click());
}

beforeEach(() => {
  store.value = { ...BASE };
  store.listeners.clear();
  writes.calls = [];
  toast.mockReset();
  ops.run.mockReset();
  ops.run.mockImplementation(async (args: unknown) => {
    const mode = (args as { mode?: string })?.mode;
    if (mode === "indexers") {
      return { indexers: [{ id: "a", name: "Site A" }] };
    }
    if (mode === "caps") return { caps: {} };
    return { results: [], count: 0 };
  });
  resetIndexerSites();
  resetIndexerCaps();
  resetDialogSearch();
});

afterEach(() => {
  cleanup();
});

describe("the usage line", () => {
  it("names the current indexer and downloader with their status", async () => {
    await mount();
    expect(usage()?.textContent).toContain("This search uses:");
    expect(usage()?.textContent).toContain("Jackett");
    expect(usage()?.textContent).toContain("qBittorrent");
    // The toggles only: the stub keeps every menu item in the DOM too.
    expect(
      usage()?.querySelectorAll(".dropdown-toggle .sdl-adv-dot-on").length
    ).toBe(2);
  });

  it("switches the indexer and persists it", async () => {
    await mount();
    pick("Prowlarr");
    await settle();

    expect(writes.calls).toContainEqual({
      indexerType: "prowlarr",
      indexerEnabled: true,
    });
    expect(toast).toHaveBeenCalledWith("Switched to Prowlarr");
    expect(usage()?.textContent).toContain("Prowlarr");
  });

  it("refuses a provider that is not configured", async () => {
    store.value = { ...BASE, prowlarrUrl: "" };
    await mount();
    pick("Prowlarr");
    await settle();

    expect(writes.calls).toEqual([]);
    expect(toast).toHaveBeenCalledWith(
      "Prowlarr is not configured yet. Fill in its address in the settings first.",
      { variant: "danger" }
    );
    expect(usage()?.textContent).toContain("Jackett");
  });

  it("switches the downloader without touching the search", async () => {
    await mount();
    pick("Transmission");
    await settle();

    expect(writes.calls).toContainEqual({
      downloaderType: "transmission",
      downloaderEnabled: true,
    });
    expect(usage()?.textContent).toContain("Transmission");
  });

  it("marks an integration that is switched off", async () => {
    store.value = { ...BASE, downloaderEnabled: false };
    await mount();
    const off = [
      ...(usage()?.querySelectorAll(
        ".dropdown-toggle .sdl-adv-dot[title='Off']"
      ) ?? []),
    ];
    expect(off.length).toBe(1);
  });
});
