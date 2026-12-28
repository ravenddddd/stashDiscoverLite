// @vitest-environment jsdom
/**
 * The downloads view reads the plugin's ledger and nothing else: the rows are
 * the heartbeat's answers, the quick buttons reach the client that holds the
 * torrent, and the whole card opens the scene (the dialog before the import,
 * Stash's own scene page after it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale, t } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { DownloadsView } from "@/features/downloads/page";
import {
  canTurnListPage,
  pagerForList,
  turnListPage,
} from "@/ui/scene-list/pager";

const api = vi.hoisted(() => ({
  rows: [] as unknown[],
  files: { files: [] as unknown[], error: "" },
  page: vi.fn((..._args: unknown[]) =>
    Promise.resolve({ rows: [] as unknown[], total: 0 })
  ),
  clear: vi.fn((..._args: unknown[]) => Promise.resolve(1)),
  action: vi.fn((..._args: unknown[]) => Promise.resolve()),
  start: vi.fn((..._args: unknown[]) => Promise.resolve()),
  listFiles: vi.fn((..._args: unknown[]) =>
    Promise.resolve({ files: [] as unknown[], error: "" })
  ),
  pickFile: vi.fn((..._args: unknown[]) => Promise.resolve()),
  refresh: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("@/api/downloads", () => ({
  downloadsPage: (...args: unknown[]) => api.page(...args),
  clearDownload: (...args: unknown[]) => api.clear(...args),
  actOnDownload: (...args: unknown[]) => api.action(...args),
  startImport: (...args: unknown[]) => api.start(...args),
  listFiles: (...args: unknown[]) => api.listFiles(...args),
  pickFile: (...args: unknown[]) => api.pickFile(...args),
  refreshRow: (...args: unknown[]) => api.refresh(...args),
}));

const whisparrApi = vi.hoisted(() => ({ act: vi.fn() }));
vi.mock("@/api/whisparr", () => ({
  whisparrAct: (...args: unknown[]) => whisparrApi.act(...args),
}));

vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () =>
    Promise.resolve([{ endpoint: "https://box.test/graphql", name: "Box" }]),
}));

vi.mock("@/ui/hooks/use-plugin-settings", () => ({
  usePluginSettings: () => ({
    whisparrUrl: "http://whisparr.test:6969",
    qbittorrentUrl: "http://qb.test:8080",
  }),
}));

const toastApi = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => toastApi.toast(...args),
}));

const modalApi = vi.hoisted(() => ({
  openSceneDialog: vi.fn(),
  listeners: new Set<(item: unknown) => void>(),
}));
vi.mock("@/features/dialog/controller", () => ({
  openSceneDialog: (...args: unknown[]) => modalApi.openSceneDialog(...args),
  subscribeDialogItem: (listener: (item: unknown) => void) => {
    modalApi.listeners.add(listener);
    return () => {
      modalApi.listeners.delete(listener);
    };
  },
}));

const scrollApi = vi.hoisted(() => ({
  scroll: vi.fn((_target: unknown, _options?: unknown) => undefined),
}));
HTMLElement.prototype.scrollIntoView = function scrollIntoView(
  this: HTMLElement,
  options?: boolean | ScrollIntoViewOptions
) {
  scrollApi.scroll(this, options);
};

const openApi = vi.hoisted(() => ({ open: vi.fn() }));
vi.stubGlobal("open", openApi.open);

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
    scene_title: "",
    scene_code: "",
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
    torrent_id: "",
    external_id: "",
    local_id: "",
    import_enabled: 1,
    metadata_at: 0,
    generate_at: 0,
    ...overrides,
  };
}

function button(container: HTMLElement, title: string): HTMLElement | null {
  return container.querySelector(`button[title="${title}"]`);
}

function byText(container: ParentNode, text: string): HTMLElement | null {
  return (
    [...container.querySelectorAll("button")].find(
      (node) => node.textContent === text
    ) ?? null
  );
}

beforeEach(() => {
  setLocale("");
  window.history.replaceState(null, "", "/");
  api.rows = [];
  api.files = { files: [] as unknown[], error: "" };
  api.page.mockImplementation(() =>
    Promise.resolve({ rows: api.rows, total: api.rows.length })
  );
  api.clear.mockClear();
  api.action.mockClear();
  api.page.mockClear();
  api.start.mockClear();
  api.listFiles.mockClear();
  api.pickFile.mockClear();
  api.refresh.mockClear();
  api.listFiles.mockImplementation(() => Promise.resolve(api.files));
  whisparrApi.act.mockClear();
  whisparrApi.act.mockResolvedValue({ state: "cancelled" });
  toastApi.toast.mockClear();
  modalApi.openSceneDialog.mockClear();
  modalApi.listeners.clear();
  scrollApi.scroll.mockClear();
  openApi.open.mockClear();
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

async function flush(turns = 6): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

function emitDialog(item: unknown): void {
  act(() => {
    for (const listener of modalApi.listeners) listener(item);
  });
}

async function turnPage(delta: 1 | -1, item: unknown): Promise<unknown | null> {
  let pending: Promise<unknown | null> | null = null;
  await act(async () => {
    pending = turnListPage(delta, item);
    await flush();
  });
  let result: unknown | null = null;
  await act(async () => {
    result = await pending;
    await flush();
  });
  return result;
}

describe("the downloads view", () => {
  it("shows the zero index for an empty ledger", async () => {
    const container = await mount();
    expect(container.textContent).toContain("0-0 of 0");
  });

  it("draws a downloading row with its progress, chips and cover", async () => {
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
    const [refs] = cacheApi.prefetch.mock.calls[0] as [unknown[]];
    expect(refs).toEqual([
      {
        url: "https://img.test/a.jpg",
        target: {
          kind: "cover",
          endpoint: "https://box.test/graphql",
          id: "scene-1",
        },
      },
      null,
    ]);
  });

  it("seeds a cover's local path before queueing it", async () => {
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

  it("opens the provider's home page from its chip", async () => {
    api.rows = [row()];
    const container = await mount();
    const chip = container.querySelector(".sdl-dl-chip-link");
    expect(chip?.getAttribute("href")).toBe("http://qb.test:8080");
    expect(chip?.getAttribute("target")).toBe("_blank");
  });

  it("words each import failure, and hides a token it does not know", async () => {
    api.rows = [
      row({ scene_key: "e:1", status: "error", error: "no files" }),
      row({ scene_key: "e:2", status: "error", error: "no folder" }),
      row({ scene_key: "e:3", status: "error", error: "no match" }),
      row({ scene_key: "e:4", status: "error", error: "brand new reason" }),
    ];
    const container = await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("has no video files Stash recognizes");
    expect(text).toContain("did not report a folder");
    expect(text).toContain("no file whose duration matches");
    expect(text).not.toContain("brand new reason");
    expect(text).toContain("Something went wrong with this download.");
  });

  it("shows the conflict note and the skipped entities", async () => {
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
    expect(container.textContent).toContain("Conflicts");
    expect(container.textContent).toContain(
      "Scanned and in the library (skipped 2 entities during the import)"
    );
    const tip = container.querySelector(".sdl-dl-tip");
    expect(tip?.getAttribute("title")).toContain("ハイビジョン");
    expect(tip?.getAttribute("title")).toContain("A was skipped");
  });

  it("shows a single conflict inline", async () => {
    api.rows = [
      row({
        status: "imported",
        local_id: "scene-9",
        warnings: JSON.stringify([
          { kind: "performer", name: "美咲", reason: "name_exists", other: "" },
        ]),
      }),
    ];
    const container = await mount();
    expect(container.textContent).toContain("Scanned and in the library (");
    expect(container.textContent).toContain("美咲");
  });

  it("queues the scan from a completed row", async () => {
    api.rows = [row({ status: "done" })];
    const container = await mount();
    await act(async () => {
      button(container, "Import")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.start).toHaveBeenCalledWith(KEY);
  });

  it("leaves a download-only row unimported", async () => {
    api.rows = [row({ status: "done", import_enabled: 0 })];
    const container = await mount();
    expect(container.textContent).toContain(
      "Download finished; this policy downloads only"
    );
    expect(button(container, "Import")).toBeNull();
  });

  it("links the cover to Stash once imported, and the card opens the dialog", async () => {
    api.rows = [row({ status: "imported", local_id: "scene-9" })];
    const container = await mount();
    const cover = container.querySelector("a.sdl-dl-cover");
    expect(cover?.getAttribute("href")).toContain("/scenes/scene-9");
    expect(container.querySelector("a.sdl-dl-title")).toBeNull();
    const card = container.querySelector(".sdl-dl-row") as HTMLElement;
    await act(async () => {
      card.click();
      await Promise.resolve();
    });
    expect(modalApi.openSceneDialog).toHaveBeenCalledTimes(1);
    const [item] = modalApi.openSceneDialog.mock.calls[0] as [
      { state?: string; localId?: string },
    ];
    expect(item.state).toBe("owned");
    expect(item.localId).toBe("scene-9");
    expect(openApi.open).not.toHaveBeenCalled();
  });

  it("opens the scene dialog from a row that is not imported", async () => {
    api.rows = [row({ status: "downloading" })];
    const container = await mount();
    const card = container.querySelector(".sdl-dl-row") as HTMLElement;
    await act(async () => {
      card.click();
      await Promise.resolve();
    });
    expect(modalApi.openSceneDialog).toHaveBeenCalledTimes(1);
    const [item] = modalApi.openSceneDialog.mock.calls[0] as [
      { endpoint: string; scene: { id: string }; state?: string },
    ];
    expect(item.endpoint).toBe("https://box.test/graphql");
    expect(item.scene.id).toBe("scene-1");
    expect(item.state).toBeUndefined();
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
    api.rows = [row({ state: "pausedDL" })];
    const paused = await mount();
    expect(button(paused, "Resume")).not.toBeNull();
    expect(paused.textContent).toContain("Paused");
  });

  it("offers no reset button while the import runs", async () => {
    api.rows = [row({ status: "importing" })];
    const container = await mount();
    expect(button(container, "Reset the scan")).toBeNull();
    expect(button(container, "Remove download")).toBeNull();
  });

  it("opens the picker and records the chosen file", async () => {
    api.rows = [row({ status: "done", error: "scene not found" })];
    api.files = {
      files: [
        { path: "A.mp4", size: 4 * 1024 * 1024, duration: 7200 },
        { path: "B.mp4", size: 2 * 1024 * 1024, duration: 3600 },
      ],
      error: "",
    };
    const container = await mount();
    await act(async () => {
      button(container, "Import")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.listFiles).toHaveBeenCalledWith(KEY);
    const run = byText(document, t("native.actions.apply"));
    await act(async () => {
      run?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.pickFile).toHaveBeenCalledWith(KEY, "A.mp4");
  });

  it("imports the only file without opening the picker", async () => {
    api.rows = [row({ status: "done", error: "scene not found" })];
    api.files = {
      files: [{ path: "A.mp4", size: 4 * 1024 * 1024, duration: 7200 }],
      error: "",
    };
    const container = await mount();
    await act(async () => {
      button(container, "Import")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(byText(document, t("native.actions.apply"))).toBeNull();
    expect(api.pickFile).toHaveBeenCalledWith(KEY, "A.mp4");
  });

  it("shows the manual steps dialog and runs the checked ones", async () => {
    api.rows = [row({ status: "imported", local_id: "scene-9" })];
    const container = await mount();
    await act(async () => {
      button(container, "Metadata and generate")?.click();
      await Promise.resolve();
    });
    const run = byText(document, t("native.actions.apply"));
    await act(async () => {
      run?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.refresh).toHaveBeenCalledWith(KEY, {
      metadata: true,
      generate: true,
    });
  });

  it("hides the manual steps button once both ran", async () => {
    api.rows = [
      row({
        status: "imported",
        local_id: "scene-9",
        metadata_at: 1,
        generate_at: 1,
      }),
    ];
    const container = await mount();
    expect(button(container, "Metadata and generate")).toBeNull();
  });

  it("deletes only the record by default", async () => {
    api.rows = [row()];
    const container = await mount();
    await act(async () => {
      button(container, "Remove download")?.click();
      await Promise.resolve();
    });
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.clear).toHaveBeenCalledWith(KEY);
    expect(api.action).not.toHaveBeenCalled();
  });

  it("removes the torrent when the box is checked", async () => {
    api.rows = [row()];
    const container = await mount();
    await act(async () => {
      button(container, "Remove download")?.click();
      await Promise.resolve();
    });
    const dialog = document.querySelector(".modal") as HTMLElement;
    const boxes = dialog.querySelectorAll("input[type=checkbox]");
    await act(async () => {
      // [0] is the disabled "delete this record" row; [1] is the client one.
      (boxes[1] as HTMLElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.action).toHaveBeenCalledWith(KEY, "remove", false);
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
    expect(button(container, t("native.actions.cancel"))).not.toBeNull();
    expect(button(container, "Open Whisparr")).not.toBeNull();
    expect(button(container, "Pause")).toBeNull();
    expect(container.textContent).toContain("HD-1080p");
    expect(container.textContent).toContain("Prowlarr");
    await act(async () => {
      button(container, "Open Whisparr")?.click();
      await Promise.resolve();
    });
    expect(openApi.open).toHaveBeenCalledWith(
      "http://whisparr.test:6969/movie/scene-1",
      "_blank",
      "noopener,noreferrer"
    );
    await act(async () => {
      button(container, t("native.actions.cancel"))?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "cancel");
  });

  it("retries a movie-gone row through the same button", async () => {
    api.rows = [
      row({ provider: "whisparr", status: "error", error: "movie gone" }),
    ];
    const container = await mount();
    expect(container.textContent).toContain(
      "Whisparr no longer has this movie"
    );
    expect(button(container, "Open Whisparr")).toBeNull();
    await act(async () => {
      button(container, "Retry")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "retry");
  });

  it("passes the address's query to the backend", async () => {
    window.history.replaceState(
      null,
      "",
      "/?q=xyz&status=attention&source=https%3A%2F%2Fbox.test%2Fgraphql&downloader=transmission&sort=title&dir=asc&page=2&per=20"
    );
    await mount();
    expect(api.page).toHaveBeenCalledWith({
      q: "xyz",
      source: "https://box.test/graphql",
      downloader: "transmission",
      statuses: ["attention"],
      sort: "title",
      dir: "asc",
      page: 2,
      per: 20,
    });
  });

  it("skips the beat while the tab is hidden and reads on return", async () => {
    vi.useFakeTimers();
    const hidden = document.hidden;
    try {
      await mount();
      const calls = api.page.mock.calls.length;
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      await act(async () => {
        vi.advanceTimersByTime(7500);
        await Promise.resolve();
      });
      expect(api.page).toHaveBeenCalledTimes(calls);
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: false,
      });
      await act(async () => {
        document.dispatchEvent(new window.Event("visibilitychange"));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(api.page).toHaveBeenCalledTimes(calls + 1);
    } finally {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      vi.useRealTimers();
    }
  });

  it("names a source the settings no longer list", async () => {
    window.history.replaceState(
      null,
      "",
      "/?source=https%3A%2F%2Fold.test%2Fgraphql"
    );
    const container = await mount();
    const toggles = [
      ...(container.querySelectorAll(".sdl-dl-toolbar .dropdown-toggle") ?? []),
    ].map((node) => node.textContent ?? "");
    expect(toggles).toContain("old.test");
  });

  it("renders the page the backend answers", async () => {
    api.rows = [row({ title: "Second page row" })];
    api.page.mockImplementation(() =>
      Promise.resolve({
        rows: api.rows,
        total: 41,
      })
    );
    const container = await mount();
    expect(container.textContent).toContain("Second page row");
    expect(container.textContent).toContain("1-1 of 41");
  });

  it("removes a Whisparr row locally", async () => {
    api.rows = [row({ provider: "whisparr", status: "cancelled" })];
    const container = await mount();
    await act(async () => {
      button(container, "Remove download")?.click();
      await Promise.resolve();
    });
    expect(
      document.querySelector(".modal [title]")?.getAttribute("title")
    ).toContain("No movie identity");
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.clear).toHaveBeenCalledWith(KEY);
  });

  it("removes the movie from Whisparr when the box is checked", async () => {
    api.rows = [
      row({ provider: "whisparr", status: "downloading", external_id: "9" }),
    ];
    const container = await mount();
    await act(async () => {
      button(container, "Remove download")?.click();
      await Promise.resolve();
    });
    const boxes = document.querySelectorAll(".modal input[type=checkbox]");
    await act(async () => {
      (boxes[1] as HTMLElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "remove", {
      files: false,
    });
    expect(api.clear).not.toHaveBeenCalled();
  });

  it("says that a running download stops with the movie", async () => {
    api.rows = [
      row({ provider: "whisparr", status: "downloading", external_id: "9" }),
    ];
    await mount();
    await act(async () => {
      button(document.body, "Remove download")?.click();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain(
      "in-progress downloads stop and are removed"
    );
  });

  it("warns when the movie went but its download could not be stopped", async () => {
    whisparrApi.act.mockResolvedValue({
      state: "removed",
      queue_failed: true,
    });
    api.rows = [
      row({ provider: "whisparr", status: "downloading", external_id: "9" }),
    ];
    await mount();
    await act(async () => {
      button(document.body, "Remove download")?.click();
      await Promise.resolve();
    });
    const boxes = document.querySelectorAll(".modal input[type=checkbox]");
    await act(async () => {
      (boxes[1] as HTMLElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(toastApi.toast).toHaveBeenCalledWith(
      "The movie was removed, but its in-progress download could not be stopped.",
      { variant: "danger" }
    );
  });

  it("registers the page's openable rows for the dialog's walk", async () => {
    api.rows = [
      row({ scene_key: "https://box.test/graphql:a" }),
      row({ scene_key: "broken" }),
      row({ scene_key: "https://box.test/graphql:b" }),
    ];
    const container = await mount();
    const cards = [
      ...container.querySelectorAll(".sdl-dl-row"),
    ] as HTMLElement[];
    await act(async () => {
      cards[0]?.click();
      await flush();
    });
    const item = modalApi.openSceneDialog.mock.calls[0]?.[0];
    const pager = pagerForList(item);
    expect(
      pager
        ?.items()
        .map((entry) => (entry as { scene: { id: string } }).scene.id)
    ).toEqual(["a", "b"]);
    expect(canTurnListPage(1, item)).toBe(false);

    // A row whose key names no scene opens nothing, so the walk skips it.
    await act(async () => {
      cards[1]?.click();
      await flush();
    });
    expect(modalApi.openSceneDialog).toHaveBeenCalledTimes(1);
  });

  it("turns the page at the dialog's edge and returns the edge card", async () => {
    window.history.replaceState(null, "", "/?per=1");
    const first = [row({ scene_key: "https://box.test/graphql:a" })];
    const second = [row({ scene_key: "https://box.test/graphql:b" })];
    api.page.mockImplementation((...args: unknown[]) => {
      const query = args[0] as { page?: number };
      return Promise.resolve({
        rows: query.page === 2 ? second : first,
        total: 2,
      });
    });
    const container = await mount();
    const card = container.querySelector(".sdl-dl-row") as HTMLElement;
    await act(async () => {
      card.click();
      await flush();
    });
    const itemA = modalApi.openSceneDialog.mock.calls[0]?.[0] as {
      scene: { id: string };
    };
    expect(itemA.scene.id).toBe("a");
    expect(canTurnListPage(1, itemA)).toBe(true);
    expect(canTurnListPage(-1, itemA)).toBe(false);

    const itemB = (await turnPage(1, itemA)) as { scene: { id: string } };
    expect(itemB.scene.id).toBe("b");
    expect(canTurnListPage(-1, itemB)).toBe(true);
    expect(canTurnListPage(1, itemB)).toBe(false);
    expect(window.location.search).toContain("page=2");
    expect(api.page).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, per: 1 })
    );
  });

  it("highlights the row the dialog is showing and scrolls to it", async () => {
    api.rows = [
      row({ scene_key: "https://box.test/graphql:a" }),
      row({ scene_key: "https://box.test/graphql:b" }),
    ];
    const container = await mount();
    const first = container.querySelector(".sdl-dl-row") as HTMLElement;
    await act(async () => {
      first.click();
      await flush();
    });
    const itemA = modalApi.openSceneDialog.mock.calls[0]?.[0];
    const items = pagerForList(itemA)?.items() ?? [];
    const itemB = items[1];

    emitDialog(itemA);
    let rows = [...container.querySelectorAll(".sdl-dl-row")] as HTMLElement[];
    expect(rows[0]?.classList.contains("sdl-dl-row-active")).toBe(true);
    expect(rows[1]?.classList.contains("sdl-dl-row-active")).toBe(false);
    expect(scrollApi.scroll).toHaveBeenCalledWith(rows[0], {
      block: "nearest",
    });

    emitDialog(itemB);
    rows = [...container.querySelectorAll(".sdl-dl-row")] as HTMLElement[];
    expect(rows[0]?.classList.contains("sdl-dl-row-active")).toBe(false);
    expect(rows[1]?.classList.contains("sdl-dl-row-active")).toBe(true);
    expect(scrollApi.scroll).toHaveBeenLastCalledWith(rows[1], {
      block: "nearest",
    });

    emitDialog(null);
    rows = [...container.querySelectorAll(".sdl-dl-row")] as HTMLElement[];
    expect(
      rows.some((entry) => entry.classList.contains("sdl-dl-row-active"))
    ).toBe(false);
  });

  it("keeps the open item and its highlight across a poll refresh", async () => {
    api.rows = [
      row({ scene_key: "https://box.test/graphql:a" }),
      row({ scene_key: "https://box.test/graphql:b" }),
    ];
    api.page.mockImplementation(() =>
      Promise.resolve({
        rows: api.rows.map((entry) => ({ ...(entry as object) })),
        total: api.rows.length,
      })
    );
    const container = await mount();
    const first = container.querySelector(".sdl-dl-row") as HTMLElement;
    await act(async () => {
      first.click();
      await flush();
    });
    const itemA = modalApi.openSceneDialog.mock.calls[0]?.[0];
    const pager = pagerForList(itemA);
    const cached = pager?.items()[0];
    emitDialog(itemA);
    scrollApi.scroll.mockClear();

    await act(async () => {
      document.dispatchEvent(new window.Event("visibilitychange"));
      await flush();
    });
    expect(api.page.mock.calls.length).toBeGreaterThan(1);
    expect(pager?.items()[0]).toBe(cached);
    expect(scrollApi.scroll).not.toHaveBeenCalled();
    expect(
      container
        .querySelectorAll(".sdl-dl-row")[0]
        ?.classList.contains("sdl-dl-row-active")
    ).toBe(true);
  });

  it("deletes the movie's files when both boxes are checked", async () => {
    api.rows = [
      row({ provider: "whisparr", status: "downloading", external_id: "9" }),
    ];
    await mount();
    await act(async () => {
      button(document.body, "Remove download")?.click();
      await Promise.resolve();
    });
    const boxes = document.querySelectorAll(".modal input[type=checkbox]");
    await act(async () => {
      (boxes[1] as HTMLElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      (boxes[2] as HTMLElement).click();
      await Promise.resolve();
    });
    await act(async () => {
      byText(document, "Remove download")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(whisparrApi.act).toHaveBeenCalledWith(KEY, "remove", {
      files: true,
    });
  });
});
