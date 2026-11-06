// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SceneActions,
  setSceneActionHandlers,
} from "@/features/modal/ui/actions";
import {
  openModalSearch,
  requestModalSearch,
} from "@/features/modal/search-state";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

type Root = { render(node: unknown): void; unmount(): void };
let container: HTMLElement;
let root: Root;

const open = vi.fn();
const search = vi.fn();
const ignore = vi.fn();
const refresh = vi.fn();

function render(): void {
  root.render(
    React.createElement(SceneActions, { target: { label: "StashDB" } })
  );
}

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
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => {
    openModalSearch({}, {});
  });
  setSceneActionHandlers({ open, search, ignore, refresh });
  document.body.innerHTML = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    render();
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.useRealTimers();
});

describe("the scene action row", () => {
  it("renders the three actions with the source's brand", () => {
    expect(button("[data-sdr-open-btn]").textContent).toContain("StashDB");
    expect(document.querySelector(".btn.btn-primary")).not.toBeNull();
    expect(document.querySelector(".sdr-ban-btn")).not.toBeNull();
  });

  it("refreshes the scene and stays disabled while it runs", async () => {
    let finish: () => void = () => {};
    refresh.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const refreshButton = button(".sdr-refresh-btn");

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

  it("opens the source page", () => {
    act(() => {
      button("[data-sdr-open-btn]").click();
    });
    expect(open).toHaveBeenCalledTimes(1);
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
    const ban = button(".sdr-ban-btn");
    act(() => {
      ban.click();
    });
    expect(ban.getAttribute("data-armed")).toBe("1");
    expect(ban.className).toContain("btn-danger");
    expect(ban.textContent).toContain("Confirm?");
    expect(ignore).not.toHaveBeenCalled();

    act(() => {
      ban.click();
    });
    expect(ignore).toHaveBeenCalledTimes(1);
    expect(ban.getAttribute("data-armed")).toBeNull();

    // A single press never confirms: arming expires after four seconds.
    act(() => {
      ban.click();
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(ban.getAttribute("data-armed")).toBeNull();
    expect(ban.textContent).toContain("Ignore");
    expect(ignore).toHaveBeenCalledTimes(1);
  });
});
