// @vitest-environment jsdom
/**
 * The tab on an ignored entity's own page.
 *
 * The state hides the entity's scenes from every Discover list, so the tab
 * that lists them would otherwise be an empty grid with no explanation. It
 * says what the state means and offers the write that ends it; the same
 * answer the Discover entity page gives.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { sessionState } from "@/features/discover-tab/state/session";

const api = vi.hoisted(() => ({
  state: null as "subscribed" | "ignored" | null,
  writes: [] as Array<[string, string, string | null]>,
}));

vi.mock("@/features/entity/state/api", () => ({
  entityStateKey: (kind: string, id: string) => `${kind}:${id}`,
  fetchState: async () => api.state,
  fetchStates: async () => new Map(),
  writeState: async (kind: string, id: string, next: string | null) => {
    api.writes.push([kind, id, next]);
    api.state = next as typeof api.state;
  },
}));

vi.mock("@/features/discover-tab/controller", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/discover-tab/controller")>();
  return {
    ...actual,
    goToPage: vi.fn(),
    retryLoad: vi.fn(),
    // The restore notice re-reads the filmography once the state write lands.
    loadMissingScenes: vi.fn(),
  };
});

import { TabPane } from "@/features/discover-tab/ui/tab-pane";

beforeEach(() => {
  api.state = null;
  api.writes = [];
  Object.assign(sessionState, {
    performerId: "1",
    entityType: "performer",
    viewState: "content",
    loadInitiated: true,
    loadError: "",
    cachedMissing: [],
    queryBoxes: [],
    perPage: 40,
    currentPage: 1,
    zoom: 1,
    searchQuery: "",
    sceneState: "normal",
    releasedOnly: false,
  });
});

afterEach(() => {
  cleanup();
});

describe("the tab of an ignored entity", () => {
  it("says what the state means instead of drawing an empty list", async () => {
    api.state = "ignored";
    const view = render(React.createElement(TabPane));

    await waitFor(() => {
      expect(view.container.querySelector(".sdl-source-hint")).not.toBeNull();
    });
    expect(view.getByText("Ignored")).toBeTruthy();
    expect(view.getByText("Restore")).toBeTruthy();
  });

  it("shows the list when the entity is not ignored", async () => {
    api.state = "subscribed";
    const view = render(React.createElement(TabPane));

    // The read lands after the first paint; wait for it before deciding.
    await waitFor(() => expect(api.state).toBe("subscribed"));
    expect(view.container.querySelector(".sdl-source-hint")).toBeNull();
  });

  it("restores through the same write the buttons make, then shows the list", async () => {
    api.state = "ignored";
    const view = render(React.createElement(TabPane));
    await waitFor(() => {
      expect(view.getByText("Restore")).toBeTruthy();
    });

    fireEvent.click(view.getByText("Restore"));

    await waitFor(() => {
      expect(api.writes).toEqual([["performer", "1", null]]);
      expect(view.container.querySelector(".sdl-source-hint")).toBeNull();
    });
  });
});
