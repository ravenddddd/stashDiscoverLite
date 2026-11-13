// @vitest-environment jsdom
/**
 * The modal's refresh is several round trips. If the reader steps to another
 * scene while it runs, the answer describes a scene that is no longer on
 * screen; the late answer must be dropped, not painted over the new one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  sceneShots: (...args: unknown[]) => api.sceneShots(...args),
}));

vi.mock("@/config/boxes", () => ({
  getStashBoxes: () => Promise.resolve([{ endpoint: ENDPOINT }]),
  boxKey: () => "key",
}));

vi.mock("@/features/tab/data/catalog-tab", () => ({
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

vi.mock("@/lib/scraper-network", () => ({
  ensureHostVerdict: () => Promise.resolve(true),
  hostOf: () => "box.test",
}));

vi.mock("@/features/modal/ui/details", () => ({
  setModalDetails: (...args: unknown[]) => api.setDetails(...args),
}));

vi.mock("@/features/modal/ui/scene-modal", () => ({
  closeSceneModal: vi.fn(),
  mountSceneModal: vi.fn(),
  openSceneModal: vi.fn(),
  setSceneModalHandlers: vi.fn(),
  setSceneModalTitle: (...args: unknown[]) => api.setTitle(...args),
}));

vi.mock("@/features/modal/search-state", () => ({
  openModalSearch: vi.fn(),
  requestModalSearch: vi.fn(),
  updateModalSearchScene: (...args: unknown[]) => api.updateSearch(...args),
}));

vi.mock("@/features/modal/ui/actions", () => ({
  setSceneActionHandlers: (next: Record<string, unknown>) => {
    captured.handlers = next;
  },
}));

vi.mock("@/features/modal/ui/search-panel", () => ({
  setSearchPanelHandlers: vi.fn(),
}));

import {
  installModalController,
  modalNavStep,
  openModal,
  type ModalItem,
} from "@/features/modal/controller";
import { sessionState } from "@/features/tab/state/session";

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
  sessionState.modal = null;
  sessionState.modalDetail = null;
  api.refreshBoxScene.mockReset();
  api.catalogScene.mockReset();
  api.sceneShots.mockReset();
  api.toast.mockReset();
  api.setDetails.mockReset();
  api.setTitle.mockReset();
  api.updateSearch.mockReset();
  captured.handlers = null;

  installModalController({
    ignore: () => undefined,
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

    const itemA: ModalItem = {
      endpoint: ENDPOINT,
      scene: { id: "a", title: "A" },
    };
    const itemB: ModalItem = {
      endpoint: ENDPOINT,
      scene: { id: "b", title: "B" },
    };

    openModal(itemA);
    await flush();

    const refresh = captured.handlers?.refresh as
      | (() => Promise<void>)
      | undefined;
    expect(refresh).toBeTypeOf("function");
    const pending = (refresh as () => Promise<void>)();
    await flush(); // the boxes answer; refreshBoxScene is still in flight

    // The reader steps to the next scene while the request is open.
    openModal(itemB);
    await flush();

    // The refresh now answers for A.
    gate.resolve({ id: "a", title: "A refreshed" });
    await pending;
    await flush();

    // B is still the scene on screen, and A's answer painted nothing.
    expect(sessionState.modal).toBe(itemB);
    expect(
      (sessionState.modalDetail as { scene?: { title?: string } })?.scene?.title
    ).toBe("scene b");
    expect(api.setTitle).not.toHaveBeenCalledWith("A refreshed");
    // Two details reads: one per open. A third would be the refresh running.
    expect(api.catalogScene).toHaveBeenCalledTimes(2);
    expect(api.toast).not.toHaveBeenCalled();
  });
});

describe("the end of the list", () => {
  it("says so when the page behind has nothing after the last card", async () => {
    const grid = document.createElement("div");
    grid.className = "sdl-card-grid";
    const card = document.createElement("div");
    card.className = "sdl-scene-card";
    const anchor = document.createElement("span");
    card.appendChild(anchor);
    grid.appendChild(card);
    document.body.appendChild(grid);
    const item = {
      endpoint: "https://box.test/graphql",
      scene: { id: "last" },
      images: [],
    } as unknown as ModalItem;
    (card as unknown as { __sdlItem?: ModalItem }).__sdlItem = item;

    const turnPage = vi.fn(() => Promise.resolve(null));
    installModalController({
      ignore: () => undefined,
      want: () => undefined,
      closed: () => undefined,
      toast: () => undefined,
      turnPage,
      canTurn: () => true,
    });
    api.catalogScene.mockResolvedValue(null);
    api.sceneShots.mockResolvedValue(null);
    try {
      openModal(item, anchor);
      await flush();

      const exhausted = vi.fn();
      expect(modalNavStep(1, exhausted)).toBe(true);
      await flush();
      expect(turnPage).toHaveBeenCalled();
      expect(exhausted).toHaveBeenCalled();
    } finally {
      grid.remove();
    }
  });
});

describe("Back while the native lightbox is open", () => {
  const item = () => ({ scene: {}, endpoint: "" }) as never;

  it("closes the dialog on a plain popstate", () => {
    sessionState.modal = item();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(sessionState.modal).toBeNull();
  });

  it("leaves the dialog alone while the lightbox unwinds its history", () => {
    sessionState.modal = item();
    const lightbox = document.createElement("div");
    lightbox.className = "Lightbox";
    document.body.appendChild(lightbox);
    try {
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(sessionState.modal).not.toBeNull();
    } finally {
      lightbox.remove();
      sessionState.modal = null;
    }
  });
});
