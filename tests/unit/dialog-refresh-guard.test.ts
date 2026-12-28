// @vitest-environment jsdom
/**
 * The modal's refresh is several round trips. If the reader steps to another
 * scene while it runs, the answer describes a scene that is no longer on
 * screen; the late answer must be dropped, not painted over the new one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerListPager } from "@/ui/scene-list/pager";

const ENDPOINT = "https://box.test/graphql";

const api = vi.hoisted(() => ({
  refreshBoxScene: vi.fn(),
  catalogScene: vi.fn(),
  sceneShots: vi.fn(),
  toast: vi.fn(),
  setDetails: vi.fn(),
  setTitle: vi.fn(),
  updateSearch: vi.fn(),
}));

const captured = vi.hoisted(() => ({
  handlers: null as null | Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  refreshBoxScene: (...args: unknown[]) => api.refreshBoxScene(...args),
  catalogScene: (...args: unknown[]) => api.catalogScene(...args),
}));
vi.mock("@/api/media", () => ({
  sceneShots: (...args: unknown[]) => api.sceneShots(...args),
}));

vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () => Promise.resolve([{ endpoint: ENDPOINT }]),
  boxKey: () => "key",
}));

vi.mock("@/data/catalog-scene", () => ({
  catalogDetailToScene: (row: { id?: string; title?: string }) => ({
    id: row.id,
    title: row.title,
  }),
}));

vi.mock("@/lib/image-cache", () => ({
  ensureShotImages: () => Promise.resolve(),
  localImage: () => undefined,
  prefetchImages: () => undefined,
}));

vi.mock("@/stores/scraper-network", () => ({
  ensureHostVerdict: () => Promise.resolve(true),
  hostOf: () => "box.test",
}));

vi.mock("@/features/dialog/details/state", () => ({
  setDialogDetails: (...args: unknown[]) => api.setDetails(...args),
}));

vi.mock("@/features/dialog/scene-dialog", () => ({
  dismissSceneDialog: vi.fn(),
  mountSceneDialog: vi.fn(),
  presentSceneDialog: vi.fn(),
  setSceneDialogHandlers: vi.fn(),
  setSceneDialogTitle: (...args: unknown[]) => api.setTitle(...args),
}));

vi.mock("@/features/dialog/search/state", () => ({
  closeDialogSearch: vi.fn(),
  openDialogSearch: vi.fn(),
  requestDialogSearch: vi.fn(),
  updateDialogSearchScene: (...args: unknown[]) => api.updateSearch(...args),
}));

vi.mock("@/features/dialog/actions/row", () => ({
  setSceneActionHandlers: (next: Record<string, unknown>) => {
    captured.handlers = next;
  },
}));

import {
  closeSceneDialog,
  dialogDecisionSurface,
  dialogNavStep,
  dialogSequence,
  installDialogController,
  openSceneDialog,
  subscribeDialogItem,
  type DialogItem,
} from "@/features/dialog/controller";
import { dialogState } from "@/features/dialog/dialog-state";
import { useCarousel } from "@/features/dialog/carousel/state";

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function flush(turns = 8): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

beforeEach(() => {
  dialogState.item = null;
  dialogState.detail = null;
  api.refreshBoxScene.mockReset();
  api.catalogScene.mockReset();
  api.sceneShots.mockReset();
  api.toast.mockReset();
  api.setDetails.mockReset();
  api.setTitle.mockReset();
  api.updateSearch.mockReset();
  captured.handlers = null;

  installDialogController({
    hide: () => undefined,
    want: () => undefined,
    closed: () => undefined,
    toast: (...args: unknown[]) => api.toast(...args),
  });
});

describe("the refresh's stale guard", () => {
  it("drops the answer when the dialog moved to another scene", async () => {
    const gate = deferred<Record<string, unknown>>();
    api.refreshBoxScene.mockReturnValue(gate.promise);
    api.catalogScene.mockImplementation((_endpoint: string, id: string) =>
      Promise.resolve({ id, title: `scene ${id}`, images: [], urls: [] })
    );
    api.sceneShots.mockResolvedValue({ urls: [], status: "none" });

    const itemA: DialogItem = {
      endpoint: ENDPOINT,
      scene: { id: "a", title: "A" },
    };
    const itemB: DialogItem = {
      endpoint: ENDPOINT,
      scene: { id: "b", title: "B" },
    };

    openSceneDialog(itemA);
    await flush();

    const refresh = captured.handlers?.refresh as
      | (() => Promise<void>)
      | undefined;
    expect(refresh).toBeTypeOf("function");
    const pending = (refresh as () => Promise<void>)();
    await flush(); // the boxes answer; refreshBoxScene is still in flight

    // The reader steps to the next scene while the request is open.
    openSceneDialog(itemB);
    await flush();

    // The refresh now answers for A.
    gate.resolve({ id: "a", title: "A refreshed" });
    await pending;
    await flush();

    // B is still the scene on screen, and A's answer painted nothing.
    expect(dialogState.item).toBe(itemB);
    expect(
      (dialogState.detail as { scene?: { title?: string } })?.scene?.title
    ).toBe("scene b");
    expect(api.setTitle).not.toHaveBeenCalledWith("A refreshed");
    // Two details reads: one per open. A third would be the refresh running.
    expect(api.catalogScene).toHaveBeenCalledTimes(2);
    expect(api.toast).not.toHaveBeenCalled();
  });

  it("keeps the refreshed detail when the open-time read lands later", async () => {
    const openRead = deferred<Record<string, unknown> | null>();
    api.catalogScene
      .mockReturnValueOnce(openRead.promise)
      .mockResolvedValueOnce({
        id: "s",
        title: "Refreshed",
        images: [],
        urls: [],
      });
    api.refreshBoxScene.mockResolvedValue({ id: "s" });
    api.sceneShots.mockResolvedValue({ urls: [], status: "none" });

    const item: DialogItem = {
      endpoint: ENDPOINT,
      scene: { id: "s", title: "Opened" },
    };
    openSceneDialog(item);
    await flush();

    // The refresh finishes first; the open-time read is still in flight.
    const refresh = captured.handlers?.refresh as () => Promise<void>;
    await refresh();
    await flush();

    openRead.resolve({ id: "s", title: "Stale", images: [], urls: [] });
    await flush();

    expect(
      (dialogState.detail as { scene?: { title?: string } })?.scene?.title
    ).toBe("Refreshed");
    expect(api.setTitle).not.toHaveBeenCalledWith("Stale");
  });
});

describe("the end of the list", () => {
  it("says so when the page behind has nothing after the last card", async () => {
    const item: DialogItem = {
      endpoint: ENDPOINT,
      scene: { id: "last" },
      images: [],
    };
    const turnPage = vi.fn(() => Promise.resolve(null));
    const unregister = registerListPager({
      items: () => [item],
      canTurn: () => true,
      turn: turnPage,
    });
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    try {
      openSceneDialog(item);
      await flush();

      const exhausted = vi.fn();
      expect(dialogNavStep(1, exhausted)).toBe(true);
      await flush();
      expect(turnPage).toHaveBeenCalled();
      expect(exhausted).toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});

describe("a failed page turn", () => {
  it("runs the nothing-left answer instead of swallowing the error", async () => {
    const item: DialogItem = {
      endpoint: ENDPOINT,
      scene: { id: "last" },
      images: [],
    };
    const unregister = registerListPager({
      items: () => [item],
      canTurn: () => true,
      turn: () => Promise.reject(new Error("read failed")),
    });
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    try {
      openSceneDialog(item);
      await flush();

      const exhausted = vi.fn();
      expect(dialogNavStep(1, exhausted)).toBe(true);
      await flush();
      expect(exhausted).toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});

describe("a page turn in flight", () => {
  function item(id: string): DialogItem {
    return {
      endpoint: ENDPOINT,
      scene: { id, title: id },
      images: [],
    } as unknown as DialogItem;
  }

  it("does not reopen after the reader closed the dialog", async () => {
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    const last = item("last");
    const gate = deferred<unknown>();
    const unregister = registerListPager({
      items: () => [last],
      canTurn: () => true,
      turn: () => gate.promise as Promise<unknown>,
    });
    try {
      openSceneDialog(last);
      await flush();

      expect(dialogNavStep(1)).toBe(true);
      closeSceneDialog();
      gate.resolve(item("edge"));
      await flush();

      expect(dialogState.item).toBeNull();
    } finally {
      unregister();
    }
  });

  it("keeps the scene opened while the turn was in flight", async () => {
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    const last = item("last");
    const other = item("other");
    const gate = deferred<unknown>();
    const unregister = registerListPager({
      items: () => [last],
      canTurn: () => true,
      turn: () => gate.promise as Promise<unknown>,
    });
    try {
      openSceneDialog(last);
      await flush();
      expect(dialogNavStep(1)).toBe(true);

      // The reader opens another scene before the list answers.
      openSceneDialog(other);
      await flush();
      gate.resolve(item("edge"));
      await flush();

      expect(dialogState.item).toBe(other);
    } finally {
      unregister();
    }
  });
});

describe("the covers an item opens with", () => {
  // The entity lists build their items from catalog rows: the covers sit on
  // the scene (`scene.images`), not on the item, and the first frame needs
  // them — the empty hero is what the reader saw instead.
  it("falls back to the scene's covers when the item carries none", async () => {
    const item = {
      endpoint: ENDPOINT,
      scene: {
        id: "a",
        title: "A",
        images: [{ url: "cover-a.jpg" }, { url: "cover-b.jpg" }],
      },
    } as unknown as DialogItem;
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue({ urls: [], status: "none" });

    openSceneDialog(item);
    // The first frame carries the cover, not the empty hero.
    expect(useCarousel.getState().images).toEqual(["cover-a.jpg"]);

    // The detail pass and the shot probe fill in the rest and leave the
    // covers in place.
    await flush();
    expect(useCarousel.getState().images).toEqual([
      "cover-a.jpg",
      "cover-b.jpg",
    ]);
    expect(useCarousel.getState().shots).toBe("none");
  });
});

describe("the refresh's covers", () => {
  it("replaces the carousel covers with the refreshed ones", async () => {
    const item = {
      endpoint: ENDPOINT,
      scene: { id: "a", title: "A" },
      images: [{ url: "old.jpg" }],
    } as unknown as DialogItem;
    api.catalogScene.mockResolvedValue({
      id: "a",
      title: "A",
      images: [],
      urls: [],
    });
    api.sceneShots.mockResolvedValue({ urls: [], status: "none" });
    openSceneDialog(item);
    await flush();

    api.refreshBoxScene.mockResolvedValue({ id: "a", title: "A refreshed" });
    api.catalogScene.mockResolvedValue({
      id: "a",
      title: "A refreshed",
      images: ["new.jpg"],
      urls: [],
    });
    const refresh = captured.handlers?.refresh as
      | (() => Promise<void>)
      | undefined;
    await (refresh as () => Promise<void>)();
    await flush();

    expect(useCarousel.getState().images).toEqual(["new.jpg"]);
  });

  it("keeps the library's own cover and drops the source cover", async () => {
    // A refresh rebuilds the slides from `catalog.scene`; the library's
    // screenshot must survive that rebuild, and the source cover behind it
    // must not come back as a second cover.
    const item = {
      endpoint: ENDPOINT,
      scene: { id: "a", title: "A" },
      images: [{ url: "old.jpg" }],
    } as unknown as DialogItem;
    api.catalogScene.mockResolvedValue({
      id: "a",
      title: "A",
      images: ["new.jpg", "still.jpg"],
      local_cover: "/scene/12/screenshot?t=5",
      urls: [],
    });
    api.sceneShots.mockResolvedValue({ urls: [], status: "none" });
    openSceneDialog(item);
    await flush();

    api.refreshBoxScene.mockResolvedValue({ id: "a", title: "A refreshed" });
    const refresh = captured.handlers?.refresh as
      | (() => Promise<void>)
      | undefined;
    await (refresh as () => Promise<void>)();
    await flush();

    expect(useCarousel.getState().images).toEqual([
      "/scene/12/screenshot?t=5",
      "still.jpg",
    ]);
  });
});

describe("a shot answer after the dialog closed", () => {
  it("does not paint or toast over the page behind", async () => {
    const gate = deferred<{
      status: string;
      error?: string;
      urls?: string[];
    }>();
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockReturnValue(gate.promise);
    const item = {
      endpoint: ENDPOINT,
      scene: { id: "a", title: "A" },
      images: [],
    } as unknown as DialogItem;

    openSceneDialog(item);
    await flush();
    closeSceneDialog();
    gate.resolve({ status: "error", error: "boom", urls: [] });
    await flush();

    expect(api.toast).not.toHaveBeenCalled();
    expect(item.shotsStatus).toBeUndefined();
  });
});

describe("Back while the native lightbox is open", () => {
  const item = () => ({ scene: {}, endpoint: "" }) as never;

  it("closes the dialog on a plain popstate", () => {
    dialogState.item = item();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(dialogState.item).toBeNull();
  });

  it("leaves the dialog alone while the lightbox unwinds its history", () => {
    dialogState.item = item();
    const lightbox = document.createElement("div");
    lightbox.className = "Lightbox";
    document.body.appendChild(lightbox);
    try {
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(dialogState.item).not.toBeNull();
    } finally {
      lightbox.remove();
      dialogState.item = null;
    }
  });
});

describe("a registered list", () => {
  it("walks its items without reading the DOM", async () => {
    // A surface that registered its items needs no grid in the document: the
    // dialog asks the registry for the list the opened item belongs to.
    const a: DialogItem = { endpoint: ENDPOINT, scene: { id: "a" } };
    const b: DialogItem = { endpoint: ENDPOINT, scene: { id: "b" } };
    const unregister = registerListPager({ items: () => [a, b] });
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    try {
      openSceneDialog(a);
      await flush();

      expect(dialogNavStep(1)).toBe(true);
      await flush();
      expect(dialogState.item).toBe(b);

      // The end of the registered list: the step asks for a page that no
      // pager can turn, and the dialog stays on the last row.
      expect(dialogNavStep(1)).toBe(true);
      await flush();
      expect(dialogState.item).toBe(b);
    } finally {
      unregister();
    }
  });
});

describe("the dialog's current card", () => {
  it("tells subscribers on open, each step and close", async () => {
    const a: DialogItem = { endpoint: ENDPOINT, scene: { id: "a" } };
    const b: DialogItem = { endpoint: ENDPOINT, scene: { id: "b" } };
    const unregister = registerListPager({ items: () => [a, b] });
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeDialogItem((item) =>
      seen.push(item ? String(item.scene.id) : null)
    );
    try {
      openSceneDialog(a);
      await flush();
      dialogNavStep(1);
      await flush();
      closeSceneDialog();
      expect(seen).toEqual(["a", "b", null]);
    } finally {
      unsubscribe();
      unregister();
    }
  });
});

describe("the surface a decision repaints", () => {
  function item(id: string): DialogItem {
    return { endpoint: ENDPOINT, scene: { id, images: [] } } as DialogItem;
  }

  it("lasts for the whole dialog and resets with the next one", async () => {
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    const a = item("a");
    const b = item("b");
    openSceneDialog(a, { fromPage: true });
    expect(dialogDecisionSurface()).toBe("page");
    const session = dialogSequence();

    // A step to the next card keeps the surface but moves the generation,
    // which is what tells a late write not to settle the new card.
    openSceneDialog(b);
    expect(dialogDecisionSurface()).toBe("page");
    expect(dialogSequence()).not.toBe(session);

    closeSceneDialog();
    expect(dialogDecisionSurface()).toBe("tab");

    // A fresh dialog does not inherit the closed one's surface.
    openSceneDialog(b);
    expect(dialogDecisionSurface()).toBe("tab");
    await flush();
  });
});
