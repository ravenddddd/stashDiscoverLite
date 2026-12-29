// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render as renderTree,
  waitFor,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/core/context";
import { installReactDom } from "./helpers/react-dom";

import { StudioFilterView } from "@/features/entities/studio";
import {
  seedPageDatasets,
  seedPageErrors,
  setPageNavigation,
} from "./helpers/page-store";

const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const boxStudioProfile = vi.fn();
const entityNotFound = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
}));
vi.mock("@/api/box-profiles", () => ({
  boxStudioProfile: (...args: unknown[]) => boxStudioProfile(...args),
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(settingsState.value),
    pluginSettingsSnapshot: () => settingsState.value,
    writePluginSetting: () => Promise.resolve(),
    settingFlag: (value: unknown, fallback = false) => {
      if (typeof value === "boolean") return value;
      if (value === undefined || value === null || value === "")
        return fallback;
      const text = String(value).trim().toLowerCase();
      return text === "true" || text === "1";
    },
  };
});

// The studio is source-only in these tests: the library lookup finds nothing.
vi.mock("@/data/studio-links", () => ({
  lookupStudios: () => Promise.resolve(new Map()),
}));

// The page resolves its source through the same rule every dataset uses.
vi.mock("@/features/core/data/base", () => ({
  resolveBase: () =>
    Promise.resolve({
      source: { endpoint: "https://javstash.org/graphql" },
      boxes: [],
      yml: {},
      since: null,
      includeUpcoming: true,
      sceneState: "normal",
      cacheOnly: true,
      includeOwned: false,
      criteria: {},
    }),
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
  seedPageDatasets({ subscribed: latest });
  seedPageErrors({});
  setPageNavigation({ studioId: "s1" });
  setPageNavigation({ studioEndpoint: "https://javstash.org/graphql" });
  setPageNavigation({ studioTab: null });
  setPageActions({
    switchView,
    ensureData: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    switchStudioTab: vi.fn(),
    entityNotFound,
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
      expect.objectContaining({
        studio_ids: ["s1"],
        missingOnly: true,
        offset: 0,
        limit: 40,
      })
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
    setPageNavigation({ studioId: "s2" });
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

  it("leaves the page when neither the library nor the source has it", async () => {
    boxStudioProfile.mockResolvedValue(null);
    renderTree(React.createElement(StudioFilterView));
    await flush();

    await waitFor(() => expect(entityNotFound).toHaveBeenCalledWith("studio"));
  });

  it("stays on the page when the source could not be read", async () => {
    // An outage is not a missing studio: the page keeps its shell.
    boxStudioProfile.mockRejectedValue(new Error("source down"));
    renderTree(React.createElement(StudioFilterView));
    await flush();
    await flush();

    expect(entityNotFound).not.toHaveBeenCalled();
  });

  it("resolves the source when the address names none", async () => {
    setPageNavigation({ studioEndpoint: null });
    boxStudioProfile.mockResolvedValue(studioProfile("s1"));
    renderTree(React.createElement(StudioFilterView));
    await flush();

    await waitFor(() =>
      expect(boxStudioProfile).toHaveBeenCalledWith(
        "https://javstash.org/graphql",
        "s1"
      )
    );
  });
});
