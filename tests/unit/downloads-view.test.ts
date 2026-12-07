// @vitest-environment jsdom
/**
 * The downloads view reads the plugin's ledger and nothing else: the rows are
 * the heartbeat's answers, a filter narrows them, the quick buttons reach the
 * client that holds the torrent, and a row opens its scene dialog.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { DownloadsView } from "@/features/downloads/page";

const api = vi.hoisted(() => ({
  rows: [] as unknown[],
  clear: vi.fn((..._args: unknown[]) => Promise.resolve(1)),
  action: vi.fn((..._args: unknown[]) => Promise.resolve()),
  reset: vi.fn((..._args: unknown[]) => Promise.resolve(true)),
  start: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("@/api/downloads", () => ({
  listDownloads: () => Promise.resolve(api.rows),
  clearDownload: (...args: unknown[]) => api.clear(...args),
  downloadAction: (...args: unknown[]) => api.action(...args),
  resetImport: (...args: unknown[]) => api.reset(...args),
  startImport: (...args: unknown[]) => api.start(...args),
}));

const whisparrApi = vi.hoisted(() => ({ act: vi.fn() }));
vi.mock("@/api/whisparr", () => ({
  whisparrAct: (...args: unknown[]) => whisparrApi.act(...args),
}));

vi.mock("@/ui/use-plugin-settings", () => ({
  usePluginSettings: () => ({ whisparrUrl: "http://whisparr.test:6969" }),
}));

const toastApi = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => toastApi.toast(...args),
}));

const modalApi = vi.hoisted(() => ({ openSceneDialog: vi.fn() }));
vi.mock("@/features/dialog/controller", () => ({
  openSceneDialog: (...args: unknown[]) => modalApi.openSceneDialog(...args),
}));

// The cache module is real (the cover fallback reads it); only the queue is
// watched, so the view's prefetch is asserted without touching the network.
const cacheApi = vi.hoisted(() => ({ prefetch: vi.fn(), note: vi.fn() }));
vi.mock("@/lib/image-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/image-cache")>();
  return {
    ...actual,
    noteImage: (...args: unknown[]) => {
      cacheApi.note(...args);
      (actual.noteImage as (...rest: unknown[]) => void)(...args);
    },
    prefetchImages: (...args: unknown[]) => cacheApi.prefetch(...args),
  };
});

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
    warnings: "",
    state: "",
    cover: "",
    cover_local: "",
    torrent_hash: "hash1",
    import_enabled: 1,
    ...overrides,
  };
}

function button(container: HTMLElement, title: string): HTMLElement | null {
  return container.querySelector(`button[title="${title}"]`);
}

beforeEach(() => {
  setLocale("");
  api.rows = [];
  api.clear.mockClear();
  api.action.mockClear();
  api.reset.mockClear();
  api.start.mockClear();
  whisparrApi.act.mockClear();
  whisparrApi.act.mockResolvedValue({ state: "cancelled" });
  toastApi.toast.mockClear();
  modalApi.openSceneDialog.mockClear();
  cacheApi.prefetch.mockClear();
  cacheApi.note.mockClear();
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

  it("draws a downloading row with its progress and cover", async () => {
    api.rows = [
      row({ cover: "https://img.test/a.jpg", cover_local: "cache/a.jpg" }),
    ];
    const container = await mount();
    expect(container.textContent).toContain("ABC-002 The Scene");
    expect(container.textContent).toContain("qBittorrent");
    expect(container.textContent).toContain("42%");
    expect(container.textContent).toContain("2.0 MB/s");
    expect(container.querySelector(".sdl-dl-bar")).not.toBeNull();
    expect(container.querySelector(".sdl-dl-cover img")).not.toBeNull();
  });

  it("queues the covers for the image cache", async () => {
    api.rows = [
      row({ cover: "https://img.test/a.jpg" }),
      row({ scene_key: "e:2", cover: "" }),
    ];
    await mount();
    const [urls] = cacheApi.prefetch.mock.calls[0] as [string[]];
    expect(urls).toEqual(["https://img.test/a.jpg", ""]);
  });

  it("seeds a cover's local path before queueing it", async () => {
    // A cover already on disk must not be queued: the queue only skips what
    // the local-image map knows, so the seeding has to run first.
    api.rows = [
      row({ cover: "https://img.test/a.jpg", cover_local: "cache/a.jpg" }),
    ];
    await mount();
    expect(cacheApi.note).toHaveBeenCalledWith(
      "https://img.test/a.jpg",
      "cache/a.jpg"
    );
    expect(cacheApi.note.mock.invocationCallOrder[0]).toBeLessThan(
      cacheApi.prefetch.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER
    );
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
      "Completed1",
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

  it("words each import failure, and hides a token it does not know", async () => {
    // The ledger keeps the backend's tokens; the row is where they become
    // sentences. An unknown token must not leak into the page as English.
    api.rows = [
      row({ scene_key: "e:1", status: "error", error: "no files" }),
      row({ scene_key: "e:2", status: "error", error: "no folder" }),
      row({
        scene_key: "e:3",
        status: "error",
        error: "durations unreadable",
      }),
      row({ scene_key: "e:4", status: "error", error: "brand new reason" }),
    ];
    const container = await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("The scan found no files");
    expect(text).toContain("did not report a folder");
    expect(text).toContain("Neither the scene nor the file");
    expect(text).not.toContain("brand new reason");
    expect(text).toContain("The downloader could not be read.");
  });

  it("words the entities an import skipped", async () => {
    api.rows = [
      row({
        status: "imported",
        local_id: "scene-9",
        warnings: JSON.stringify([
          {
            kind: "tag",
            name: "ハイビジョン",
            reason: "alias_collision",
            other: "HD Available",
          },
          {
            kind: "performer",
            name: "A",
            reason: "ambiguous_alias",
            other: "",
          },
        ]),
      }),
    ];
    const container = await mount();
    const text = container.textContent ?? "";
    expect(text).toContain(
      "Tag ハイビジョン was skipped: the name is already an alias of HD Available."
    );
    expect(text).toContain(
      "Performer A was skipped: more than one local record uses it as an alias."
    );
  });

  it("ignores a warnings value it cannot parse", async () => {
    api.rows = [row({ status: "imported", warnings: "not json" })];
    const container = await mount();
    expect(container.textContent).not.toContain("not json");
  });

  it("queues the scan from a completed row", async () => {
    api.rows = [row({ status: "done" })];
    const container = await mount();
    await act(async () => {
      button(container, "Scan now")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.start).toHaveBeenCalledWith(KEY);
  });

  it("leaves a download-only row unimported", async () => {
    api.rows = [row({ status: "done", import_enabled: 0 })];
    const container = await mount();
    expect(container.textContent).toContain("Downloaded only");
    expect(button(container, "Scan now")).toBeNull();
  });

  it("opens the scene dialog instead of a link", async () => {
    api.rows = [row({ status: "imported", local_id: "scene-9" })];
    const container = await mount();
    expect(container.querySelector("a")).toBeNull();
    await act(async () => {
      button(container, "Open scene")?.click();
      await Promise.resolve();
    });
    expect(modalApi.openSceneDialog).toHaveBeenCalledTimes(1);
    const [item] = modalApi.openSceneDialog.mock.calls[0] as [
      {
        endpoint: string;
        boxName?: string;
        scene: { id: string };
        state?: string;
        localId?: string;
      },
    ];
    expect(item.endpoint).toBe("https://box.test/graphql");
    // The details block's source row needs the box name.
    expect(item.boxName).toBeTruthy();
    expect(item.scene.id).toBe("scene-1");
    // The imported row names its local record, so the dialog takes the
    // in-library branch even without a source link.
    expect(item.state).toBe("owned");
    expect(item.localId).toBe("scene-9");
  });

  it("opens a not-yet-imported row without the owned branch", async () => {
    api.rows = [row({ status: "downloading" })];
    const container = await mount();
    await act(async () => {
      button(container, "Open scene")?.click();
      await Promise.resolve();
    });
    const [item] = modalApi.openSceneDialog.mock.calls[0] as [
      { state?: string; localId?: string },
    ];
    expect(item.state).toBeUndefined();
    expect(item.localId).toBeUndefined();
  });

  it("pauses a downloading row through the client", async () => {
    api.rows = [row()];
    const container = await mount();
    await act(async () => {
      button(container, "Pause")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.action).toHaveBeenCalledWith(KEY, "pause");
    // A paused row offers the way back.
    api.rows = [row({ state: "pausedDL" })];
    const paused = await mount();
    expect(button(paused, "Resume")).not.toBeNull();
  });

  it("hands a stuck scan back from its row", async () => {
    api.rows = [row({ status: "importing" })];
    const container = await mount();
    await act(async () => {
      button(container, "Reset the scan")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.reset).toHaveBeenCalledWith(KEY);
    expect(toastApi.toast).toHaveBeenCalled();
  });

  it("stops tracking through the ledger op", async () => {
    api.rows = [row()];
    const container = await mount();
    await act(async () => {
      button(container, "Stop tracking")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.clear).toHaveBeenCalledWith(KEY);
    expect(toastApi.toast).toHaveBeenCalled();
  });

  it("offers cancel and open on a Whisparr row, not the client controls", async () => {
    api.rows = [
      row({
        provider: "whisparr",
        status: "downloading",
        external_id: "9",
        quality: "HD-1080p",
        indexer: "Prowlarr",
      }),
    ];
    const container = await mount();
    expect(button(container, "Cancel")).not.toBeNull();
    expect(button(container, "Open Whisparr")).not.toBeNull();
    expect(button(container, "Pause")).toBeNull();
    expect(button(container, "Remove download")).toBeNull();
    expect(container.textContent).toContain("HD-1080p");
    expect(container.textContent).toContain("Prowlarr");
    await act(async () => {
      button(container, "Cancel")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "cancel");
    expect(toastApi.toast).toHaveBeenCalled();
  });

  it("stops and resumes upgrade tracking on an imported row", async () => {
    api.rows = [
      row({
        provider: "whisparr",
        status: "imported",
        external_id: "9",
        track_upgrades: 1,
      }),
    ];
    const container = await mount();
    await act(async () => {
      button(container, "Stop tracking upgrades")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "untrack");

    api.rows = [
      row({
        provider: "whisparr",
        status: "imported",
        external_id: "9",
        track_upgrades: 0,
      }),
    ];
    const again = await mount();
    await act(async () => {
      button(again, "Track upgrades")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "track");
  });

  it("offers retry on a cancelled Whisparr row", async () => {
    api.rows = [
      row({ provider: "whisparr", status: "cancelled", external_id: "9" }),
    ];
    const container = await mount();
    await act(async () => {
      button(container, "Retry")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "retry");
  });

  it("removes the torrent after a confirmation", async () => {
    api.rows = [row()];
    const container = await mount();
    await act(async () => {
      button(container, "Remove download")?.click();
      await Promise.resolve();
    });
    const confirm = [...document.querySelectorAll("button")].find(
      (node) => node.textContent === "Confirm"
    );
    expect(confirm).not.toBeUndefined();
    await act(async () => {
      confirm?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.action).toHaveBeenCalledWith(KEY, "remove", false);
  });
});
