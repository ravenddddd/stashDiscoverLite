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

import { TagFilterView } from "@/features/entities/tag";
import {
  seedPageDatasets,
  seedPageErrors,
  setPageNavigation,
} from "./helpers/page-store";

const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const boxTagProfile = vi.fn();
const entityNotFound = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
}));
vi.mock("@/api/box-profiles", () => ({
  boxTagProfile: (...args: unknown[]) => boxTagProfile(...args),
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
  seedPageDatasets({ subscribed: latest });
  seedPageErrors({});
  setPageNavigation({ tagId: "t1" });
  setPageNavigation({ tagEndpoint: "https://javstash.org/graphql" });
  setPageNavigation({ tagTab: null });
  setPageActions({
    switchView,
    ensureData: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    switchTagTab: vi.fn(),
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
    expect(container.querySelector(".sdl-title-mark")).not.toBeNull();
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_ids: ["t1"],
        missingOnly: true,
        offset: 0,
        limit: 40,
      })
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
    setPageNavigation({ tagId: "t2" });
    rerender(React.createElement(TagFilterView));
    await flush();

    expect(container.querySelector(".tag-name")).toBeNull();
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();

    next.resolve(tagProfile("t2"));
    await flush();
    expect(container.querySelector(".tag-name")?.textContent).toBe("Tag t2");
  });

  it("leaves the page when neither the library nor the source has it", async () => {
    boxTagProfile.mockResolvedValue(null);
    renderTree(React.createElement(TagFilterView));
    await flush();

    await waitFor(() => expect(entityNotFound).toHaveBeenCalledWith("tag"));
  });
});
