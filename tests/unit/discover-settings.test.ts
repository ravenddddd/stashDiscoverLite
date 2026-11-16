// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { installReactDom } from "./helpers/react-dom";
import { resetPluginSettingsCache } from "@/config/plugin-settings";
import { setPageActions } from "@/features/discover/context";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import { pageState } from "@/features/discover/state";
import { SettingsView } from "@/features/settings/page";

const runPluginOp = vi.hoisted(() => vi.fn());
const syncStatus = vi.hoisted(() => ({ truncated: 0 }));

vi.mock("@/api/plugin-op", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plugin-op")>();
  return { ...actual, runPluginOp };
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetPluginSettingsCache();
  syncStatus.truncated = 0;
  runPluginOp.mockReset();
  runPluginOp.mockImplementation((args: { op?: string }) => {
    if (args?.op === "sync.daemon") {
      return Promise.resolve({
        running: true,
        pid: 123,
        heartbeat_age_ms: 900,
      });
    }
    if (args?.op === "sync.status") {
      return Promise.resolve({
        at: Date.now() - 60_000,
        summary: {
          groups: 2,
          pages: 3,
          rows: 4,
          truncated: syncStatus.truncated,
        },
      });
    }
    // Mirrors the fetch stub: an op the page does not care about answers
    // `undefined`, which is what a real call returns without a backend.
    return Promise.resolve(undefined);
  });
  pageState.d = {};
  pageState.err = {};
  pageState.boxes = [];
  installReactDom();
  setPageActions({
    render: vi.fn(),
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
  setDiscoverBridge({
    boxes: () => pageState.boxes as unknown[],
    setBoxes: (boxes) => {
      pageState.boxes = boxes;
    },
    reload: vi.fn(),
    toast: vi.fn(),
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
            plugins: { stashDiscoverLite: settings },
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

/** Renders and drains the several microtasks the sync section awaits. */
async function renderSettled(): Promise<HTMLElement> {
  let content: HTMLElement | null = null;
  await act(async () => {
    content = render();
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  return content as unknown as HTMLElement;
}

/** The setting row whose heading is exactly `heading`. */
function settingRow(
  content: HTMLElement,
  heading: string
): Element | undefined {
  return [...content.querySelectorAll(".setting")].find(
    (node) => (node.querySelector("h3")?.textContent || "").trim() === heading
  );
}

/** The request bodies the page sent, for asserting a settings write. */
function fetchBodies(): string[] {
  return (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(
    (call) => {
      const init = call[1] as { body?: string } | undefined;
      return String(init?.body ?? "");
    }
  );
}

describe("renderSettings", () => {
  it("shows whether the ownership mirror could be read", async () => {
    stubSettings({});
    const stats = {
      file_bytes: 1024,
      wal_bytes: 0,
      page_count: 1,
      free_bytes: 0,
      journal_mode: "wal",
      quick_check: ["ok"],
      healthy: true,
      schema_version: 37,
      schema_expected: 37,
      schema_ok: true,
      disk_free_bytes: 1024 * 1024,
    };
    runPluginOp.mockImplementation((args: { op?: string }) => {
      if (args?.op === "db.stats") return Promise.resolve(stats);
      if (args?.op === "catalog.refresh_owned") {
        return Promise.resolve({ refreshed: true, detail: "", count: 4321 });
      }
      return Promise.resolve(undefined);
    });
    const ok = await renderLoaded();
    expect(ok.textContent).toContain("Library ownership");
    expect(ok.textContent).toContain("4321 links");

    runPluginOp.mockImplementation((args: { op?: string }) => {
      if (args?.op === "db.stats") return Promise.resolve(stats);
      if (args?.op === "catalog.refresh_owned") {
        return Promise.resolve({
          refreshed: false,
          detail: "Stash database is not reachable",
          count: 0,
        });
      }
      return Promise.resolve(undefined);
    });
    const failed = await renderLoaded();
    expect(failed.textContent).toContain(
      "Could not read Stash's database: Stash database is not reachable"
    );
  });

  it("renders every section with catalog labels", () => {
    const content = render();
    const text = content.textContent || "";
    expect(text).toContain("Plugin settings");
    expect(text).toContain("Indexer and downloader");
    expect(text).toContain("Subscription sync");
    // The module labels come from the catalog, not from a missing `en` field.
    expect(text).toContain("Sync now");
    expect(text).not.toContain("Scan all subscriptions");
  });

  it("locks the cache default while the scene filter default is a decision view", async () => {
    // A wanted or hidden default makes every list read the decisions, so the
    // cache row says so instead of offering a switch with no effect.
    stubSettings({ sceneState: "wanted" });
    const content = await renderLoaded();
    const locked = settingRow(content, "Scene defaults")?.querySelector(
      ".sdl-cache-toggle"
    ) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    expect(locked.className).toContain("btn-primary");
    // The word still says what the list reads; only the disabled state says
    // the reader did not pick it.
    expect(
      locked
        .closest(".sdl-dp-setting-pair")
        ?.querySelector(".sdl-dp-setting-state")?.textContent
    ).toBe("Cached");
    expect(locked.getAttribute("aria-label")).toBe("Read: Cached");

    // Back to the normal default: the stored cache answer returns.
    stubSettings({});
    const plain = await renderLoaded();
    const live = settingRow(plain, "Scene defaults")?.querySelector(
      ".sdl-cache-toggle"
    ) as HTMLButtonElement;
    expect(live.disabled).toBe(false);
    expect(live.className).toContain("btn-secondary");
  });

  it("keeps the integration fields hidden while their control is off", async () => {
    const content = await renderLoaded();
    const headings = [...content.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings).toContain("Indexer");
    expect(headings).toContain("Downloader");
    // Nothing configured: both start off, and the fields follow the controls.
    expect(headings).not.toContain("Indexer URL");
    expect(headings).not.toContain("Indexer type");
    expect(headings).not.toContain("Downloader URL");
  });

  it("offers the indexer's provider in its own row, off included", async () => {
    // Configured Jackett: no switch, and no second row for the provider — the
    // one select names the provider, and Off is a choice like the others.
    stubSettings({ jackettUrl: "http://jackett:9117", jackettApiKey: "k" });
    const content = await renderLoaded();
    const select = settingRow(content, "Indexer")?.querySelector(
      "select"
    ) as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual([
      "off",
      "jackett",
      "prowlarr",
    ]);
    expect(select.value).toBe("jackett");

    await act(async () => {
      fireEvent.change(select, { target: { value: "off" } });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") &&
          body.includes('"indexerEnabled":false')
      )
    ).toBe(true);
  });

  it("writes the provider and the switch in one pass", async () => {
    // One decision, one write: a provider change also turns the integration
    // on, and the page must not redraw between the two halves.
    stubSettings({ jackettUrl: "http://jackett:9117", jackettApiKey: "k" });
    const content = await renderLoaded();
    const select = settingRow(content, "Indexer")?.querySelector(
      "select"
    ) as HTMLSelectElement;

    await act(async () => {
      fireEvent.change(select, { target: { value: "prowlarr" } });
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
    });
    const writes = fetchBodies().filter((body) =>
      body.includes("configurePlugin")
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('"indexerType":"prowlarr"');
    expect(writes[0]).toContain('"indexerEnabled":true');
  });

  it("reports the media worker, with a restart only while it is stopped", async () => {
    stubSettings({});
    runPluginOp.mockImplementation((args: { op?: string }) => {
      if (args?.op === "media.daemon") {
        return Promise.resolve({ running: true, pid: 7708 });
      }
      return Promise.resolve(undefined);
    });
    const running = await renderLoaded();
    expect(running.textContent).toContain("Background work");
    expect(running.textContent).toContain("Running (PID 7708)");
    expect(running.querySelector(".sdl-media-restart")).toBeNull();

    runPluginOp.mockImplementation((args: { op?: string }) => {
      if (args?.op === "media.daemon") {
        return Promise.resolve({ running: false, pid: null });
      }
      return Promise.resolve(undefined);
    });
    const stopped = await renderLoaded();
    expect(stopped.textContent).toContain("Stopped");
    await act(async () => {
      fireEvent.click(stopped.querySelector(".sdl-media-restart") as Element);
      await Promise.resolve();
    });
    expect(
      runPluginOp.mock.calls.some(
        ([args]) =>
          (args as { op?: string; payload?: { action?: string } })?.op ===
            "media.daemon" &&
          (args as { payload?: { action?: string } })?.payload?.action ===
            "start"
      )
    ).toBe(true);
  });

  it("keeps the scene dialog row after the performer defaults", async () => {
    stubSettings({});
    const content = await renderLoaded();
    const headings = [...content.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings.indexOf("Scene dialog")).toBeGreaterThan(
      headings.indexOf("Performer defaults")
    );
    // The ignored counts are on the source rows now, not a row of their own.
    expect(headings).not.toContain("Ignored entities");
  });

  it("offers the downloader's type in its own row, off included", async () => {
    // Configured: the downloader control defaults to on and its rows appear.
    stubSettings({ qbittorrentUrl: "http://qb:8080" });
    const content = await renderLoaded();
    const select = settingRow(content, "Downloader")?.querySelector(
      "select"
    ) as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual([
      "off",
      "qbittorrent",
      "transmission",
    ]);
    expect(select.textContent).toContain("Transmission");
    expect(select.value).toBe("qbittorrent");
  });

  it("says what the last sync pass refreshed", async () => {
    stubSettings({});
    const content = await renderSettled();
    expect(content.textContent).toContain("3 requests · 4 scenes");
  });

  it("warns when the last sync hit the request limit", async () => {
    syncStatus.truncated = 1;
    stubSettings({});
    const content = await renderSettled();
    expect(content.textContent).toContain("3 requests · 4 scenes");
    expect(content.textContent).toContain("hit the request limit");
  });

  it("defaults the request limit to ten and writes a change", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Max requests");
    expect(row).toBeDefined();
    const input = row?.querySelector("input[type=number]") as HTMLInputElement;
    expect(input.value).toBe("10");
    await act(async () => {
      fireEvent.change(input, { target: { value: "25" } });
      fireEvent.blur(input);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") &&
          body.includes('"syncRequestLimit":25')
      )
    ).toBe(true);
  });

  it("turns a zero recent range into the default", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Recent range");
    const input = row?.querySelector("input[type=number]") as HTMLInputElement;
    expect(input.value).toBe("30");
    await act(async () => {
      fireEvent.change(input, { target: { value: "0" } });
      fireEvent.blur(input);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") && body.includes('"recentDays":"30"')
      )
    ).toBe(true);
    // The field shows what was committed, not the discarded zero.
    expect(input.value).toBe("30");
  });

  it("puts the subscription sync rows in reading order", async () => {
    // What happened, then the three knobs, then the switch, then the process
    // and the manual actions.
    stubSettings({});
    const content = await renderSettled();
    const section = [...content.querySelectorAll(".setting-section")].find(
      (node) => node.querySelector("h1")?.textContent === "Subscription sync"
    );
    const order = [...(section?.querySelectorAll(".setting h3") ?? [])].map(
      (node) => node.textContent?.trim()
    );
    expect(order).toEqual([
      "Last sync",
      "Recent range",
      "Sync interval",
      "Max requests",
      "Sync subscriptions in the background",
      "Sync now",
    ]);
  });

  it("shows the process state inside the switch row", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Sync subscriptions in the background");
    expect(row?.querySelector(".sdl-dp-syncstate")?.textContent).toContain(
      "Running (PID 123)"
    );
    expect(row?.querySelector("#sdl-dp-sync-enabled")).not.toBeNull();
    // No separate process row: the state belongs to the switch.
    expect(content.textContent).not.toContain("Sync worker");
  });

  it("edits the sync interval in hours, a day by default", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Sync interval");
    const input = row?.querySelector("input[type=number]") as HTMLInputElement;
    expect(input.value).toBe("24");
    expect(row?.querySelector(".sdl-number-unit")?.textContent).toBe("hours");
    await act(async () => {
      fireEvent.change(input, { target: { value: "6" } });
      fireEvent.blur(input);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") &&
          body.includes('"recentRefreshHours":6')
      )
    ).toBe(true);
  });

  it("shows the multiplication for the configured sources", async () => {
    // The formula is an example, not a promise: all kinds in use and every
    // group at the cap. It only appears when there is a source to multiply.
    pageState.boxes = [
      { endpoint: "https://a.test/graphql" },
      { endpoint: "https://b.test/graphql" },
    ] as never;
    const content = render();
    expect(content.textContent).toContain("2 × 3 × 10 = 60 requests");
    // The example sits on its own line under the scope sentence.
    const row = settingRow(content, "Max requests");
    expect(row?.querySelector(".sub-heading")?.textContent).toContain(
      "\nWith the current 2 sources"
    );
  });

  it("queues a forced sync from the row", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Sync now");
    const button = [...(row?.querySelectorAll("button") ?? [])].find(
      (node) => (node.textContent || "").trim() === "Sync"
    );
    expect(button).toBeDefined();
    await act(async () => {
      fireEvent.click(button as HTMLButtonElement);
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("runPluginTask") && body.includes('"force":true')
      )
    ).toBe(true);
  });

  it("says the section only touches subscriptions", async () => {
    stubSettings({});
    const content = await renderSettled();
    expect(content.textContent).toContain(
      "Refreshes only the performers, studios and tags you subscribe to"
    );
  });

  it("turns background sync off with the switch, and stops the process", async () => {
    // The switch is the only control: it writes the setting (visible) before
    // asking the backend, so a stop the next page load undoes cannot happen.
    stubSettings({});
    const content = await renderSettled();
    const toggle = content.querySelector(
      "#sdl-dp-sync-enabled"
    ) as HTMLInputElement;
    // On by default: a fresh install syncs between visits.
    expect(toggle.checked).toBe(true);
    // No separate process row with its own Start/Stop buttons.
    expect(
      [...content.querySelectorAll("button")].some(
        (node) => (node.textContent || "").trim() === "Stop"
      )
    ).toBe(false);
    await act(async () => {
      fireEvent.click(toggle);
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") &&
          body.includes('"syncEnabled":false')
      )
    ).toBe(true);
    expect(
      runPluginOp.mock.calls.some(
        (call) =>
          (call[0] as { op?: string; payload?: { action?: string } }).op ===
            "sync.daemon" &&
          (call[0] as { payload?: { action?: string } }).payload?.action ===
            "stop"
      )
    ).toBe(true);
  });
});
