// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SceneActions,
  setSceneActionHandlers,
} from "@/features/dialog/actions/row";
import { dialogState } from "@/features/dialog/dialog-state";
import {
  openDialogSearch,
  requestDialogSearch,
} from "@/features/dialog/search/state";

vi.mock("@/features/dialog/actions/local-scenes", () => ({
  useLocalScenes: () => ({
    scenes: [
      {
        id: "local-1",
        title: "Local",
        code: "LOC-001",
        organized: false,
        updatedAt: "",
        height: 1080,
      },
    ],
    loading: false,
  }),
}));

const downloadsForScenes = vi.hoisted(() =>
  vi.fn(() => Promise.resolve([] as unknown[]))
);
vi.mock("@/api/downloads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/downloads")>()),
  downloadsForScenes,
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { usePluginSettingsStore } from "@/config/plugin-settings";
import { setIndexerHealth } from "@/features/dialog/search/state";
import { indexerIdentity } from "@/config/indexer-identity";

// The action row reads the plugin settings to decide whether the search
// button belongs on it; a real read would go to the network.
const settingsState = vi.hoisted(() => ({
  value: {
    indexerEnabled: true,
    jackettUrl: "http://jackett:9117",
    jackettApiKey: "key",
  } as Record<string, unknown>,
}));
vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(settingsState.value),
  };
});

function applySettings(next: Record<string, unknown>): void {
  settingsState.value = next;
  usePluginSettingsStore.setState({ settings: next });
}

const search = vi.fn();
const hide = vi.fn();
const want = vi.fn();
const wanted = vi.fn(() => false);
const isHidden = vi.fn(() => false);
const refresh = vi.fn();
const scrapeShots = vi.fn();

function button(selector: string): HTMLButtonElement {
  const found = document.querySelector(selector);
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`missing button: ${selector}`);
  }
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  wanted.mockReturnValue(false);
  isHidden.mockReturnValue(false);
  downloadsForScenes.mockResolvedValue([]);
  vi.useFakeTimers();
  dialogState.item = null;
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => {
    openDialogSearch({}, {});
  });
  setSceneActionHandlers({
    search,
    hide,
    want,
    wanted,
    hidden: isHidden,
    refresh,
    refetchShots: vi.fn(),
    scrapeShots,
  });
  applySettings({
    indexerEnabled: true,
    jackettUrl: "http://jackett:9117",
    jackettApiKey: "key",
  });
  setIndexerHealth({
    ...indexerIdentity(settingsState.value, "jackett"),
    down: false,
  });
  document.body.innerHTML = "";
  act(() => {
    render(React.createElement(SceneActions));
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the scene action row", () => {
  it("renders the refresh, search, want and hide actions", () => {
    expect(document.querySelector(".sdl-refresh-btn")).not.toBeNull();
    expect(document.querySelector(".btn.btn-primary")).not.toBeNull();
    expect(document.querySelector(".sdl-want-btn")).not.toBeNull();
    expect(document.querySelector(".sdl-hide-btn")).not.toBeNull();
  });

  it("hides the search action when the indexer is off", () => {
    cleanup();
    applySettings({ jackettUrl: "", jackettApiKey: "" });
    act(() => {
      render(React.createElement(SceneActions));
    });
    // The row is still there; only the button that could not work is gone.
    expect(document.querySelector(".btn.btn-primary")).toBeNull();
    expect(document.querySelector(".sdl-want-btn")).not.toBeNull();
    expect(document.querySelector(".sdl-hide-btn")).not.toBeNull();
  });

  it("hides the search action after a Jackett connection failure", () => {
    cleanup();
    act(() => {
      setIndexerHealth({
        ...indexerIdentity(settingsState.value, "jackett"),
        down: true,
      });
    });
    act(() => {
      render(React.createElement(SceneActions));
    });
    expect(document.querySelector(".btn.btn-primary")).toBeNull();
  });

  it("arms the want button before it marks the scene", () => {
    const wantButton = button(".sdl-want-btn");
    // The start state comes from the controller; false leaves it secondary.
    expect(wantButton.getAttribute("aria-pressed")).toBe("false");
    act(() => {
      wantButton.click();
    });
    expect(want).not.toHaveBeenCalled();
    expect(wantButton.getAttribute("data-armed")).toBe("1");
    expect(wantButton.textContent).toContain("Confirm want");

    act(() => {
      wantButton.click();
    });
    expect(want).toHaveBeenCalledTimes(1);
    expect(wantButton.getAttribute("data-armed")).toBeNull();
    expect(wantButton.getAttribute("aria-pressed")).toBe("true");
    expect(wantButton.textContent).toContain("Wanted");
  });

  it("disables both decision buttons until the write settles", async () => {
    let finish: () => void = () => {};
    want.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const wantButton = button(".sdl-want-btn");
    const hideButton = button(".sdl-hide-btn");

    act(() => {
      wantButton.click();
    });
    act(() => {
      wantButton.click();
    });
    expect(want).toHaveBeenCalledTimes(1);
    expect(wantButton.disabled).toBe(true);
    expect(hideButton.disabled).toBe(true);
    // The mark the reader asked for stays visible while it lands.
    expect(wantButton.getAttribute("aria-pressed")).toBe("true");

    // The other action is locked too: a press on it starts nothing.
    act(() => {
      hideButton.click();
    });
    expect(hide).not.toHaveBeenCalled();

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(wantButton.disabled).toBe(false);
    expect(hideButton.disabled).toBe(false);
  });

  it("refreshes the scene and stays disabled while it runs", async () => {
    let finish: () => void = () => {};
    refresh.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const refreshButton = button(".sdl-refresh-btn");

    act(() => {
      refreshButton.click();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refreshButton.disabled).toBe(true);

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(refreshButton.disabled).toBe(false);
  });

  it("starts a search", () => {
    act(() => {
      button(".btn.btn-primary").click();
    });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("shows the search as running while the panel works", () => {
    act(() => {
      requestDialogSearch();
    });
    expect(button(".btn.btn-primary").disabled).toBe(true);
    expect(button(".btn.btn-primary").textContent).toContain("Searching…");
  });

  it("arms the hide button before it confirms", () => {
    const hideButton = button(".sdl-hide-btn");
    act(() => {
      hideButton.click();
    });
    expect(hideButton.getAttribute("data-armed")).toBe("1");
    expect(hideButton.className).toContain("btn-warning");
    expect(hideButton.textContent).toContain("Confirm hide");
    expect(hide).not.toHaveBeenCalled();

    act(() => {
      hideButton.click();
    });
    expect(hide).toHaveBeenCalledTimes(1);
    expect(hideButton.getAttribute("data-armed")).toBeNull();
    // The confirmed state names itself; the next press takes the mark off.
    expect(hideButton.textContent).toContain("Hidden");
    expect(hideButton.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      hideButton.click();
    });
    expect(hide).toHaveBeenCalledTimes(2);
    expect(hideButton.textContent).toContain("Hide");
    expect(hideButton.getAttribute("aria-pressed")).toBe("false");
  });

  it("replaces want/hide with the local scene for an owned item", () => {
    cleanup();
    dialogState.item = {
      state: "owned",
      endpoint: "https://javstash.org/graphql",
      scene: { id: "s1" },
    };
    act(() => {
      render(React.createElement(SceneActions));
    });
    // The refresh and the way out stay; the acquisition actions do not.
    expect(document.querySelector(".sdl-refresh-btn")).not.toBeNull();
    expect(document.querySelector(".sdl-want-btn")).toBeNull();
    expect(document.querySelector(".sdl-hide-btn")).toBeNull();
    expect(document.querySelector(".sdl-open-stash-btn")).not.toBeNull();
  });

  it("draws the search button on an owned scene", () => {
    cleanup();
    dialogState.item = {
      state: "owned",
      endpoint: "https://javstash.org/graphql",
      scene: { id: "s1" },
    };
    act(() => {
      render(React.createElement(SceneActions));
    });
    // The results are still worth reading; the panel refuses the push.
    expect(document.querySelector(".sdl-dp-bico")).not.toBeNull();
  });

  it("disarms without confirming after four seconds", () => {
    const hideButton = button(".sdl-hide-btn");
    act(() => {
      hideButton.click();
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(hideButton.getAttribute("data-armed")).toBeNull();
    expect(hideButton.textContent).toContain("Hide");
    expect(hide).not.toHaveBeenCalled();
  });

  it("starts in the hidden state and un-hides in one press", () => {
    cleanup();
    isHidden.mockReturnValue(true);
    act(() => {
      render(React.createElement(SceneActions));
    });
    const hideButton = button(".sdl-hide-btn");
    expect(hideButton.textContent).toContain("Hidden");
    expect(hideButton.className).toContain("btn-warning");
    expect(hideButton.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      hideButton.click();
    });
    expect(hide).toHaveBeenCalledTimes(1);
    expect(hideButton.textContent).toContain("Hide");
    expect(hideButton.getAttribute("aria-pressed")).toBe("false");
  });

  it("scrapes shots and trailer from a link picked in the refresh menu", async () => {
    scrapeShots.mockResolvedValueOnce(undefined);
    const item = document.querySelector(
      ".sdl-refresh-more .dropdown-item"
    ) as HTMLElement;
    expect(item.textContent).toContain("Scrape");
    act(() => {
      item.click();
    });
    const input = document.querySelector(
      "#sdl-scrape-link-input"
    ) as HTMLInputElement;
    expect(input).not.toBeNull();
    const submit = document.querySelector(
      ".sdl-scrape-link-dialog .btn-primary"
    ) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    act(() => {
      fireEvent.change(input, {
        target: { value: " https://www.data18.com/scenes/12345 " },
      });
    });
    await act(async () => {
      fireEvent.click(submit);
    });
    expect(scrapeShots).toHaveBeenCalledWith(
      "https://www.data18.com/scenes/12345"
    );
    expect(document.querySelector(".sdl-scrape-link-dialog")).toBeNull();
  });
});
