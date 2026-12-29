// @vitest-environment jsdom
/**
 * The head's source picker names this browser's pick.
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

const sourcesApi = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  calls: 0,
}));
vi.mock("@/api/sources", () => ({
  sourceList: () => {
    sourcesApi.calls += 1;
    return Promise.resolve(sourcesApi.rows);
  },
}));

const settingsApi = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));
vi.mock("@/ui/hooks/use-plugin-settings", () => ({
  usePluginSettings: () => settingsApi.settings,
}));

import { resetStashBoxesCache } from "@/data/source-rows";

import { SourcePicker } from "@/features/discover/source-picker";
import { setSourcePick } from "@/stores/source-pick";
import { setPageNavigation } from "./helpers/page-store";

const STASHDB = "https://stashdb.org/graphql";
const JAVSTASH = "https://javstash.org/graphql";
const ROWS = [
  { name: "StashDB", endpoint: STASHDB },
  { name: "JavStash", endpoint: JAVSTASH },
].map((box) => ({
  ...box,
  listed: true,
  enabled: true,
  status: "ok",
  version: "",
  build_type: "",
  detail: "",
  failures: 0,
  retry_at: 0,
}));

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
  setSourcePick("");
  localStorage.clear();
  sourcesApi.rows = ROWS;
  sourcesApi.calls = 0;
  resetStashBoxesCache();
  settingsApi.settings = {
    sources: JSON.stringify([
      { endpoint: STASHDB, enabled: true },
      { endpoint: JAVSTASH, enabled: true },
    ]),
  };
  setPageNavigation({ sourceEndpoint: null });
});

afterEach(() => {
  cleanup();
  setPageNavigation({ sourceEndpoint: null });
});

describe("the head's source picker", () => {
  it("names the browser's pick", async () => {
    setSourcePick(JAVSTASH);
    expect(toggleText(await mount())).toBe("JavStash");
  });

  it("keeps naming it when the page's own source differs", async () => {
    setSourcePick(JAVSTASH);
    setPageNavigation({ sourceEndpoint: STASHDB });
    expect(toggleText(await mount())).toBe("JavStash");
  });

  it("falls back to the settings' first source", async () => {
    setPageNavigation({ sourceEndpoint: JAVSTASH });
    expect(toggleText(await mount())).toBe("StashDB");
  });

  it("keeps the switch named on a remount without another source read", async () => {
    setSourcePick(JAVSTASH);
    expect(toggleText(await mount())).toBe("JavStash");
    cleanup();
    const calls = sourcesApi.calls;
    const container = await mount();
    expect(toggleText(container)).toBe("JavStash");
    expect(sourcesApi.calls).toBe(calls);
  });
});
