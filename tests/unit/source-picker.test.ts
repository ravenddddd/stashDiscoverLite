// @vitest-environment jsdom
/**
 * The head's source picker names this tab's session pick.
 *
 * The address's own source belongs to the list's switch in the toolbar; the
 * two controls are layers, not copies, so changing the page's source must
 * leave the head's button alone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";

const boxesApi = vi.hoisted(() => ({
  boxes: [] as Array<{ endpoint: string; name: string; api_key?: string }>,
}));
vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () => Promise.resolve(boxesApi.boxes),
}));

const settingsApi = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));
vi.mock("@/ui/use-plugin-settings", () => ({
  usePluginSettings: () => settingsApi.settings,
}));

import { pageState } from "@/features/discover/state";
import { SourcePicker } from "@/features/discover/ui/source-picker";

const STASHDB = "https://stashdb.org/graphql";
const JAVSTASH = "https://javstash.org/graphql";
const BOXES = [
  { name: "StashDB", endpoint: STASHDB, api_key: "k1" },
  { name: "JavStash", endpoint: JAVSTASH, api_key: "k2" },
];

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(SourcePicker, { onChanged: () => undefined })
    ).container;
  });
  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

function toggleText(container: HTMLElement): string {
  return container.querySelector(".sdl-source-pick button")?.textContent ?? "";
}

beforeEach(() => {
  installReactDom();
  sessionStorage.clear();
  boxesApi.boxes = BOXES;
  settingsApi.settings = {
    sources: JSON.stringify([
      { endpoint: STASHDB, enabled: true },
      { endpoint: JAVSTASH, enabled: true },
    ]),
  };
  pageState.sourceEndpoint = null;
});

afterEach(() => {
  cleanup();
  pageState.sourceEndpoint = null;
});

describe("the head's source picker", () => {
  it("names the tab's session pick", async () => {
    sessionStorage.setItem("SDL:sourcePick", JAVSTASH);
    expect(toggleText(await mount())).toBe("JavStash");
  });

  it("keeps naming it when the page's own source differs", async () => {
    sessionStorage.setItem("SDL:sourcePick", JAVSTASH);
    pageState.sourceEndpoint = STASHDB;
    expect(toggleText(await mount())).toBe("JavStash");
  });

  it("falls back to the settings' first source", async () => {
    pageState.sourceEndpoint = JAVSTASH;
    expect(toggleText(await mount())).toBe("StashDB");
  });
});
