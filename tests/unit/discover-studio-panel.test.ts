// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/features/discover/state";
import { StudioFilterView } from "@/features/discover/views/studio-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const boxStudioProfile = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  boxStudioProfile: (...args: unknown[]) => boxStudioProfile(...args),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve(settingsState.value),
  pluginSettingsSnapshot: () => settingsState.value,
  writePluginSetting: () => Promise.resolve(),
  settingFlag: (value: unknown, fallback = false) => {
    if (typeof value === "boolean") return value;
    if (value === undefined || value === null || value === "") return fallback;
    const text = String(value).trim().toLowerCase();
    return text === "true" || text === "1";
  },
}));

// The studio is source-only in these tests: the library lookup finds nothing.
vi.mock("@/data/studio-links", () => ({
  lookupStudios: () => Promise.resolve(new Map()),
}));

const latest = {
  source: { endpoint: "https://javstash.org/graphql", apiKey: "k" },
};

function studioProfile(id: string) {
  return {
    id,
    name: `Studio ${id}`,
    image: "",
    aliases: [`alias-${id}`],
    urls: [],
    parent: null,
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  settingsState.value = {};
  document.body.innerHTML = "";
  pageState.d = { subscribed: latest };
  pageState.err = {};
  pageState.studioId = "s1";
  pageState.studioEndpoint = "https://javstash.org/graphql";
  pageState.studioTab = null;
  setPageActions({
    render,
    switchView,
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    switchStudioTab: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL,
  });
  callGQL.mockResolvedValue({});
  catalogScenes.mockResolvedValue({ count: 0, scenes: [] });
});

afterEach(() => {
  cleanup();
});

describe("StudioFilterView", () => {
  it("renders the studio's name and aliases, with the default logo", async () => {
    boxStudioProfile.mockResolvedValue(studioProfile("s1"));
    const { container } = renderTree(React.createElement(StudioFilterView));
    await flush();

    expect(container.querySelector(".studio-name")?.textContent).toBe(
      "Studio s1"
    );
    expect(container.querySelector(".alias-head")?.textContent).toBe(
      "alias-s1"
    );
    // No logo on the source: Stash's default studio image stands in.
    expect(container.querySelector("img.logo")?.getAttribute("src")).toContain(
      "studio.svg"
    );
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ studio: "s1", missingOnly: true })
    );
  });

  it("spins in the panel until the record is in", async () => {
    const pending = deferred<ReturnType<typeof studioProfile>>();
    boxStudioProfile.mockReturnValueOnce(pending.promise);
    const { container } = renderTree(React.createElement(StudioFilterView));
    await flush();

    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(container.querySelector(".studio-name")).toBeNull();
    expect(container.querySelector(".detail-expand-collapse")).toBeNull();
    // The tabs area is part of the page, not of the loading panel.
    expect(container.querySelector(".studio-tabs")).not.toBeNull();

    pending.resolve(studioProfile("s1"));
    await flush();
    expect(container.querySelector(".studio-name")?.textContent).toBe(
      "Studio s1"
    );
    expect(container.querySelector(".LoadingIndicator")).toBeNull();
  });

  it("clears the previous studio while the next one loads", async () => {
    boxStudioProfile.mockResolvedValueOnce(studioProfile("s1"));
    const { container, rerender } = renderTree(
      React.createElement(StudioFilterView)
    );
    await flush();
    expect(container.querySelector(".studio-name")?.textContent).toBe(
      "Studio s1"
    );

    const next = deferred<ReturnType<typeof studioProfile>>();
    boxStudioProfile.mockReturnValueOnce(next.promise);
    pageState.studioId = "s2";
    rerender(React.createElement(StudioFilterView));
    await flush();

    // The outgoing studio's name must not sit under the incoming spinner.
    expect(container.querySelector(".studio-name")).toBeNull();
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();

    next.resolve(studioProfile("s2"));
    await flush();
    expect(container.querySelector(".studio-name")?.textContent).toBe(
      "Studio s2"
    );
  });
});
