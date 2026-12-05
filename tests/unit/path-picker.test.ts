// @vitest-environment jsdom
/**
 * The folder picker: the confirm button is the proof that the folder exists.
 *
 * A typed path that never answers the directory query cannot be picked —
 * otherwise a mapping would be saved for a folder Stash cannot list, and the
 * path test would only report it later.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  callGQL: vi.fn(
    (..._args: unknown[]): Promise<Record<string, unknown>> =>
      Promise.resolve({})
  ),
}));
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => api.callGQL(...args),
}));

import { PathPicker } from "@/features/settings/sources/path-picker";

function answer(query: string, variables?: unknown): Record<string, unknown> {
  if (query.includes("configuration")) {
    return {
      configuration: {
        general: { stashes: [{ path: "/data", excludeVideo: false }] },
      },
    };
  }
  const path = String((variables as { path?: string })?.path ?? "");
  if (path === "/data") {
    return {
      directory: { path: "/data", parent: null, directories: ["/data/a"] },
    };
  }
  // Missing, a file, or unreadable: Stash answers with an error.
  throw new Error("not a directory");
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  });
}

function confirm(container: HTMLElement): HTMLButtonElement {
  return [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "Confirm"
  ) as HTMLButtonElement;
}

const NATIVE: Record<string, string> = {
  "actions.confirm": "Confirm",
  "actions.cancel": "Cancel",
  "actions.clear": "Clear",
  "actions.close": "Close",
  "actions.select_folders": "Select folders",
  "setup.folder.file_path": "File path",
  "setup.folder.up_dir": "Up a directory",
};

beforeEach(() => {
  setLocale("");
  installReactDom();
  setNativeFormatter(({ id }) => NATIVE[id] ?? id);
  api.callGQL.mockReset();
  api.callGQL.mockImplementation((query: unknown, variables?: unknown) =>
    // A rejected promise, not a synchronous throw: the picker reads the
    // answer through .then/.catch.
    Promise.resolve().then(() => answer(String(query), variables))
  );
});

afterEach(() => {
  cleanup();
  setNativeFormatter(null);
});

describe("the folder picker", () => {
  it("confirms a folder Stash listed", async () => {
    let container: HTMLElement = document.createElement("div");
    await act(async () => {
      container = renderTree(
        React.createElement(PathPicker, {
          start: "/data",
          onPick: () => undefined,
          onClose: () => undefined,
        })
      ).container;
    });
    await flush();

    expect(confirm(container).disabled).toBe(false);
  });

  it("refuses a typed path Stash cannot list", async () => {
    let container: HTMLElement = document.createElement("div");
    await act(async () => {
      container = renderTree(
        React.createElement(PathPicker, {
          start: "/data",
          onPick: () => undefined,
          onClose: () => undefined,
        })
      ).container;
    });
    await flush();

    const input = container.querySelector(
      ".sdl-path-input"
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: "/data/gone" } });
      // The input debounces its query; let the timer fire before checking.
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    await flush();

    expect(confirm(container).disabled).toBe(true);
    expect(container.textContent).toContain("Could not read the folder.");
  });
});
