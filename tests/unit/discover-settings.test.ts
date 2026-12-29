// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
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
import { installUiLocale } from "@/config/ui-locale";
import { setLocaleOverride } from "@/lib/i18n";
import { setPageActions } from "@/features/core/context";
import { setDiscoverBridge } from "@/stores/discover-bridge";

import { SettingsView } from "@/features/settings/page";
import {
  pageSnapshot,
  seedPageDatasets,
  seedPageErrors,
  setPageBoxes,
} from "./helpers/page-store";

const runPluginOp = vi.hoisted(() => vi.fn());

vi.mock("@/api/plugin-op", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plugin-op")>();
  return {
    ...actual,
    runPluginOp,
    storeOp: (op: string, payload?: Record<string, unknown>) =>
      runPluginOp(
        payload === undefined
          ? { mode: "store", op }
          : { mode: "store", op, payload }
      ),
  };
});

beforeAll(() => installUiLocale());

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetPluginSettingsCache();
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
          attempted: 3,
          failed: 1,
          partial: 1,
          pages: 3,
          rows: 4,
        },
      });
    }
    // Mirrors the fetch stub: an op the page does not care about answers
    // `undefined`, which is what a real call returns without a backend.
    return Promise.resolve(undefined);
  });
  seedPageDatasets({});
  seedPageErrors({});
  setPageBoxes([]);
  installReactDom();
  setPageActions({
    switchView: vi.fn(),
    ensureData: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  setDiscoverBridge({
    boxes: () => pageSnapshot().boxes as unknown[],
    setBoxes: (boxes) => {
      setPageBoxes(boxes);
    },
    reload: vi.fn(),
    toast: vi.fn(),
  });
});

afterEach(() => {
  setLocaleOverride(null);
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
      ok: true,
      status: 200,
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
  it("renders every section with catalog labels", () => {
    const content = render();
    const text = content.textContent || "";
    expect(text).toContain("Plugin settings");
    expect(text).toContain("Providers");
    expect(text).toContain("Refresh");
    expect(text).toContain("Subscription sync");
    // The module labels come from the catalog, not from a missing `en` field.
    expect(text).toContain("Sync now");
    expect(text).not.toContain("Scan all subscriptions");
  });

  it("keeps the provider fields hidden while their control is off", async () => {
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
      "torznab",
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
    // One decision, one write: a provider change also turns the switch on,
    // and the page must not redraw between the two halves.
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

  it("treats a generic Torznab URL as configured without a key", async () => {
    stubSettings({
      indexerType: "torznab",
      torznabUrl: "http://nzb:5076/torznab",
    });
    const content = await renderLoaded();
    const select = settingRow(content, "Indexer")?.querySelector(
      "select"
    ) as HTMLSelectElement;
    expect(select.value).toBe("torznab");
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

  it("keeps the scene dialog row after the performer default filters", async () => {
    stubSettings({});
    const content = await renderLoaded();
    const headings = [...content.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings.indexOf("Scene dialog")).toBeGreaterThan(
      headings.indexOf("Performer page default filters")
    );
    const rows: Array<[string, string]> = [
      ["Scene page default filters", "scenes list"],
      ["Performer page default filters", "performers list"],
    ];
    for (const [heading, hint] of rows) {
      expect(
        settingRow(content, heading)?.querySelector(".sub-heading")?.textContent
      ).toContain(hint);
    }
    // The ignored counts are on the source rows now, not a row of their own.
    expect(headings).not.toContain("Ignored entities");
  });

  it("offers the plugin's own interface language", async () => {
    stubSettings({ uiLocale: "zh-CN" });
    const content = await renderLoaded();
    // The stored choice is applied while the card loads, so the row is drawn
    // in the chosen language.
    const row = settingRow(content, "界面语言");
    const select = row?.querySelector("select") as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual([
      "",
      "en-GB",
      "ja-JP",
      "zh-CN",
      "zh-TW",
    ]);
    expect(select.value).toBe("zh-CN");
    // Each language is named in its own language, as Stash's picker does —
    // not in the language the interface is currently in.
    const labels = [...select.options].map(
      (option) => option.textContent ?? ""
    );
    expect(labels.some((label) => label.includes("日本語"))).toBe(true);
    expect(labels.some((label) => label.includes("日语"))).toBe(false);

    await act(async () => {
      fireEvent.change(select, { target: { value: "" } });
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(fetchBodies().some((body) => body.includes('"uiLocale":""'))).toBe(
      true
    );
  });

  it("treats a language it has no catalog for as automatic", async () => {
    stubSettings({ uiLocale: "de-DE" });
    const content = await renderLoaded();
    const row = settingRow(content, "Interface language");
    expect((row?.querySelector("select") as HTMLSelectElement).value).toBe("");
  });

  it("offers the downloader's type in its own row, off included", async () => {
    // Configured: the downloader control defaults to on and its rows appear.
    stubSettings({
      downloaderType: "qbittorrent",
      qbittorrentUrl: "http://qb:8080",
    });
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
    expect(content.textContent).toContain(
      "2/3 groups · 3 requests · 4 scenes · 1 failed (1 partial)"
    );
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
          body.includes("configurePlugin") && body.includes('"recentDays":30')
      )
    ).toBe(true);
    // The field shows what was committed, not the discarded zero.
    expect(input.value).toBe("30");
  });

  it("puts the subscription sync rows in reading order", async () => {
    // What happened, the favourites import, then the window, then the switch,
    // then the manual actions.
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
      "Import favourites",
      "Recent range",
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

  it("edits the list interval, a day by default", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "List refresh interval");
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

  it("edits the entity interval on its own clock", async () => {
    stubSettings({});
    const content = await renderSettled();
    const row = settingRow(content, "Entity refresh interval");
    const input = row?.querySelector("input[type=number]") as HTMLInputElement;
    expect(input.value).toBe("24");
    await act(async () => {
      fireEvent.change(input, { target: { value: "12" } });
      fireEvent.blur(input);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(
      fetchBodies().some(
        (body) =>
          body.includes("configurePlugin") &&
          body.includes('"entityRefreshHours":12')
      )
    ).toBe(true);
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

  it("does not start or stop the process when the setting write fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = String(init?.body ?? "");
        if (body.includes("configurePlugin")) throw new Error("busy");
        return {
          json: async () => ({
            data: {
              configuration: { plugins: { stashDiscoverLite: {} } },
            },
          }),
        };
      })
    );
    const content = await renderSettled();
    const toggle = content.querySelector(
      "#sdl-dp-sync-enabled"
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.click(toggle);
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    // The permission was never flipped on disk; acting on it anyway would
    // leave the disk and the process disagreeing until the next page load.
    expect(
      runPluginOp.mock.calls.some(
        (call) =>
          (call[0] as { op?: string; payload?: { action?: string } }).op ===
            "sync.daemon" &&
          ["start", "stop"].includes(
            String(
              (call[0] as { payload?: { action?: string } }).payload?.action ??
                ""
            )
          )
      )
    ).toBe(false);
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
