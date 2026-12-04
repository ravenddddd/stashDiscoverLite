// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  runSceneAction,
  SceneActions,
  setSceneActionHandlers,
} from "@/features/modal/ui/actions";
import { modalState } from "@/features/modal/modal-state";
import {
  openModalSearch,
  requestModalSearch,
} from "@/features/modal/search-state";

vi.mock("@/features/modal/ui/owned-scenes", () => ({
  useOwnedScenes: () => ({
    scenes: [
      {
        id: "local-1",
        title: "Local",
        code: "LOC-001",
        organized: false,
        updatedAt: "",
        size: 1024,
        height: 1080,
        path: "/library/local.mp4",
      },
    ],
    loading: false,
  }),
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { setIndexerDown } from "@/features/modal/search-state";

// The action row reads the plugin settings to decide whether the search
// button belongs on it; a real read would go to the network.
const settingsState = vi.hoisted(() => ({
  value: {
    indexerEnabled: true,
    jackettUrl: "http://jackett:9117",
    jackettApiKey: "key",
  } as Record<string, unknown>,
}));
vi.mock("@/config/plugin-settings", () => ({
  pluginSettingsSnapshot: () => settingsState.value,
  subscribePluginSettings: () => () => undefined,
  readPluginSettings: () => Promise.resolve(settingsState.value),
  settingFlag: (value: unknown) =>
    value === true || value === "true" || value === 1,
}));

const search = vi.fn();
const ignore = vi.fn();
const want = vi.fn();
const wanted = vi.fn(() => false);
const isIgnored = vi.fn(() => false);
const refresh = vi.fn();

function button(selector: string): HTMLButtonElement {
  const found = document.querySelector(selector);
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`missing button: ${selector}`);
  }
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  modalState.modal = null;
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => {
    openModalSearch({}, {});
  });
  setSceneActionHandlers({
    search,
    ignore,
    want,
    wanted,
    ignored: isIgnored,
    refresh,
  });
  settingsState.value = {
    indexerEnabled: true,
    jackettUrl: "http://jackett:9117",
    jackettApiKey: "key",
  };
  setIndexerDown(false);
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
  it("renders the refresh, search, want and ignore actions", () => {
    expect(document.querySelector(".sdl-refresh-btn")).not.toBeNull();
    expect(document.querySelector(".btn.btn-primary")).not.toBeNull();
    expect(document.querySelector(".sdl-want-btn")).not.toBeNull();
    expect(document.querySelector(".sdl-ban-btn")).not.toBeNull();
  });

  it("hides the search action when the indexer is off", () => {
    cleanup();
    settingsState.value = { jackettUrl: "", jackettApiKey: "" };
    act(() => {
      render(React.createElement(SceneActions));
    });
    // The row is still there; only the button that could not work is gone.
    expect(document.querySelector(".btn.btn-primary")).toBeNull();
    expect(document.querySelector(".sdl-want-btn")).not.toBeNull();
    expect(document.querySelector(".sdl-ban-btn")).not.toBeNull();
  });

  it("hides the search action after a Jackett connection failure", () => {
    cleanup();
    act(() => {
      setIndexerDown(true);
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
      requestModalSearch();
    });
    expect(button(".btn.btn-primary").disabled).toBe(true);
    expect(button(".btn.btn-primary").textContent).toContain("Searching...");
  });

  it("arms the ignore button before it confirms", () => {
    const ban = button(".sdl-ban-btn");
    act(() => {
      ban.click();
    });
    expect(ban.getAttribute("data-armed")).toBe("1");
    expect(ban.className).toContain("btn-warning");
    expect(ban.textContent).toContain("Confirm ignore");
    expect(ignore).not.toHaveBeenCalled();

    act(() => {
      ban.click();
    });
    expect(ignore).toHaveBeenCalledTimes(1);
    expect(ban.getAttribute("data-armed")).toBeNull();
    // The confirmed state names itself; the next press takes the mark off.
    expect(ban.textContent).toContain("Ignored");
    expect(ban.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      ban.click();
    });
    expect(ignore).toHaveBeenCalledTimes(2);
    expect(ban.textContent).toContain("Ignore");
    expect(ban.getAttribute("aria-pressed")).toBe("false");
  });

  it("replaces want/ignore with the local scene for an owned item", () => {
    cleanup();
    modalState.modal = {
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
    expect(document.querySelector(".sdl-ban-btn")).toBeNull();
    expect(document.querySelector(".sdl-open-stash-btn")).not.toBeNull();
  });

  it("ignores the want/ignore shortcuts for an owned scene", () => {
    modalState.modal = {
      state: "owned",
      endpoint: "https://javstash.org/graphql",
      scene: { id: "s1" },
    };
    act(() => {
      runSceneAction("want");
      runSceneAction("ignore");
    });
    expect(want).not.toHaveBeenCalled();
    expect(ignore).not.toHaveBeenCalled();
  });

  it("disarms without confirming after four seconds", () => {
    const ban = button(".sdl-ban-btn");
    act(() => {
      ban.click();
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(ban.getAttribute("data-armed")).toBeNull();
    expect(ban.textContent).toContain("Ignore");
    expect(ignore).not.toHaveBeenCalled();
  });

  it("starts in the ignored state and un-ignores in one press", () => {
    cleanup();
    isIgnored.mockReturnValueOnce(true);
    act(() => {
      render(React.createElement(SceneActions));
    });
    const ban = button(".sdl-ban-btn");
    expect(ban.textContent).toContain("Ignored");
    expect(ban.className).toContain("btn-warning");
    expect(ban.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      ban.click();
    });
    expect(ignore).toHaveBeenCalledTimes(1);
    expect(ban.textContent).toContain("Ignore");
    expect(ban.getAttribute("aria-pressed")).toBe("false");
  });
});
