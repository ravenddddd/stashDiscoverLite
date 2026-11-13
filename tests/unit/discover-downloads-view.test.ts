// @vitest-environment jsdom
/**
 * The downloads view reads the plugin's ledger and nothing else: the rows are
 * the heartbeat's answers, a filter narrows them, and stopping tracking lifts
 * the scene's lock through the same op.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { DownloadsView } from "@/features/discover/views/downloads";

const api = vi.hoisted(() => ({
  rows: [] as unknown[],
  clear: vi.fn((..._args: unknown[]) => Promise.resolve(1)),
}));

vi.mock("@/api/downloads", () => ({
  listDownloads: () => Promise.resolve(api.rows),
  clearDownload: (...args: unknown[]) => api.clear(...args),
}));

const toastApi = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => toastApi.toast(...args),
}));

const catalogApi = vi.hoisted(() => ({
  runPluginTask: vi.fn((..._args: unknown[]) => Promise.resolve("job-1")),
}));
vi.mock("@/api/catalog", () => ({
  runPluginTask: (...args: unknown[]) => catalogApi.runPluginTask(...args),
}));

const KEY = "https://box.test/graphql:scene-1";

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    scene_key: KEY,
    provider: "qbittorrent",
    title: "ABC-002 The Scene",
    status: "downloading",
    progress: 0.42,
    dlspeed: 2 * 1024 * 1024,
    eta: 360,
    added_at: Date.now() - 60_000,
    error: "",
    ...overrides,
  };
}

beforeEach(() => {
  setLocale("");
  api.rows = [];
  api.clear.mockClear();
  toastApi.toast.mockClear();
  catalogApi.runPluginTask.mockClear();
  installReactDom();
});

afterEach(() => {
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(DownloadsView)).container;
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

describe("the downloads view", () => {
  it("shows an empty list with a hint", async () => {
    const container = await mount();
    expect(container.textContent).toContain("No downloads yet");
  });

  it("draws a downloading row with its progress", async () => {
    api.rows = [row()];
    const container = await mount();
    expect(container.textContent).toContain("ABC-002 The Scene");
    expect(container.textContent).toContain("qBittorrent");
    expect(container.textContent).toContain("42%");
    expect(container.textContent).toContain("2.0 MB/s");
    expect(container.querySelector(".sdl-dl-bar")).not.toBeNull();
  });

  it("counts each state on its filter", async () => {
    api.rows = [
      row(),
      row({ scene_key: "e:2", status: "done", title: "Done One" }),
      row({ scene_key: "e:3", status: "imported", title: "Imported One" }),
      row({
        scene_key: "e:4",
        status: "error",
        error: "missing",
        title: "Bad One",
      }),
    ];
    const container = await mount();
    const chips = [...container.querySelectorAll(".sdl-dl-filter")];
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "All4",
      "Downloading1",
      "Awaiting import1",
      "In library1",
      "Needs attention1",
    ]);

    const attention = chips[4] as HTMLElement;
    await act(async () => {
      attention.click();
      await Promise.resolve();
    });
    expect(container.querySelectorAll(".sdl-dl-row")).toHaveLength(1);
    expect(container.textContent).toContain(
      "The downloader no longer has this torrent."
    );
  });

  it("queues the import from a completed row", async () => {
    api.rows = [row({ status: "done" })];
    const container = await mount();
    const button = [...container.querySelectorAll("button")].find(
      (node) => node.textContent === "Import now"
    );
    await act(async () => {
      button?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(catalogApi.runPluginTask).toHaveBeenCalledWith("Import", {
      scene_key: KEY,
    });
  });

  it("opens the library scene once the import linked one", async () => {
    api.rows = [row({ status: "imported", local_id: "scene-9" })];
    const container = await mount();
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toContain("/scenes/scene-9");
  });

  it("stops tracking through the ledger op", async () => {
    api.rows = [row()];
    const container = await mount();
    const stop = [...container.querySelectorAll("button")].find(
      (node) => node.textContent === "Stop tracking"
    );
    await act(async () => {
      stop?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.clear).toHaveBeenCalledWith(KEY);
    expect(toastApi.toast).toHaveBeenCalled();
  });
});
