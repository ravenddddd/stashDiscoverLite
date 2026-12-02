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
import { TagFilterView } from "@/features/discover/views/tag-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const boxTagProfile = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  boxTagProfile: (...args: unknown[]) => boxTagProfile(...args),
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

// The tag is source-only in these tests: the library lookup finds nothing.
vi.mock("@/data/tag-links", () => ({
  lookupTags: () => Promise.resolve(new Map()),
}));

const latest = {
  source: { endpoint: "https://javstash.org/graphql", apiKey: "k" },
};

function tagProfile(id: string) {
  return {
    id,
    name: `Tag ${id}`,
    description: `about ${id}`,
    aliases: [`alias-${id}`],
  };
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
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
  pageState.tagId = "t1";
  pageState.tagEndpoint = "https://javstash.org/graphql";
  pageState.tagTab = null;
  setPageActions({
    render,
    switchView,
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    switchTagTab: vi.fn(),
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

describe("TagFilterView", () => {
  it("renders the tag's name, aliases and description", async () => {
    boxTagProfile.mockResolvedValue(tagProfile("t1"));
    const { container } = renderTree(React.createElement(TagFilterView));
    await flush();

    expect(container.querySelector(".tag-name")?.textContent).toBe("Tag t1");
    expect(container.querySelector(".alias-head")?.textContent).toBe(
      "alias-t1"
    );
    expect(
      container.querySelector(".detail-item.description .detail-item-value")
        ?.textContent
    ).toBe("about t1");
    // The record came from the source, so the name carries the cloud.
    expect(container.querySelector(".sdl-title-cloud")).not.toBeNull();
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ tag: "t1", missingOnly: true })
    );
  });

  it("spins in the panel until the record is in", async () => {
    const pending = deferred<ReturnType<typeof tagProfile>>();
    boxTagProfile.mockReturnValueOnce(pending.promise);
    const { container } = renderTree(React.createElement(TagFilterView));
    await flush();

    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(container.querySelector(".tag-name")).toBeNull();
    // The tabs area is part of the page, not of the loading panel.
    expect(container.querySelector(".tag-tabs")).not.toBeNull();

    pending.resolve(tagProfile("t1"));
    await flush();
    expect(container.querySelector(".tag-name")?.textContent).toBe("Tag t1");
    expect(container.querySelector(".LoadingIndicator")).toBeNull();
  });

  it("clears the previous tag while the next one loads", async () => {
    boxTagProfile.mockResolvedValueOnce(tagProfile("t1"));
    const { container, rerender } = renderTree(
      React.createElement(TagFilterView)
    );
    await flush();
    expect(container.querySelector(".tag-name")?.textContent).toBe("Tag t1");

    const next = deferred<ReturnType<typeof tagProfile>>();
    boxTagProfile.mockReturnValueOnce(next.promise);
    pageState.tagId = "t2";
    rerender(React.createElement(TagFilterView));
    await flush();

    expect(container.querySelector(".tag-name")).toBeNull();
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();

    next.resolve(tagProfile("t2"));
    await flush();
    expect(container.querySelector(".tag-name")?.textContent).toBe("Tag t2");
  });
});
