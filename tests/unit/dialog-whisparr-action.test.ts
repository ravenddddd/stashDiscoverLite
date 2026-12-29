// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale } from "@/lib/i18n";

const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));
vi.mock("@/ui/hooks/use-plugin-settings", () => ({
  usePluginSettings: () => store.settings,
}));

const api = vi.hoisted(() => ({
  downloadsForScenes: vi.fn(),
  startImport: vi.fn(),
}));
vi.mock("@/api/downloads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/downloads")>();
  return {
    ...actual,
    downloadsForScenes: api.downloadsForScenes,
    startImport: api.startImport,
  };
});

const push = vi.hoisted(() => vi.fn());
vi.mock("@/api/whisparr", () => ({ whisparrPush: push }));

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/ui/toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/toast")>()),
  toast,
}));

import { WhisparrAction } from "@/features/dialog/actions/whisparr-action";
import { dialogState } from "@/features/dialog/dialog-state";
import { isOwnedScene } from "@/data/scenes";

const READY = {
  whisparrUrl: "http://whisparr.test:6969",
  whisparrApiKey: "k",
  whisparrEnabled: true,
  whisparrQualityProfileId: "1",
  whisparrRoots: JSON.stringify([
    { root: "/stash/archived", stashPath: "/data/Downloads/archived" },
  ]),
};

const SCENE = {
  endpoint: "https://stashdb.org/graphql",
  scene: { id: "abc", title: "A scene", code: "ABC-1" },
  state: "none",
};

beforeEach(() => {
  store.settings = { ...READY };
  api.downloadsForScenes.mockReset();
  api.downloadsForScenes.mockResolvedValue([]);
  api.startImport.mockReset();
  api.startImport.mockResolvedValue(undefined);
  push.mockReset();
  toast.mockReset();
  installReactDom();
  setLocale("");
  dialogState.item = { ...SCENE };
});

afterEach(cleanup);

function mount(): HTMLElement {
  return render(
    React.createElement(WhisparrAction, {
      owned: isOwnedScene(dialogState.item),
    })
  ).container;
}

function button(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector(".sdl-whisparr-btn");
}

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: "whisparr",
    status: "downloading",
    progress: 0.45,
    group: "active",
    ...overrides,
  };
}

describe("the Whisparr action", () => {
  it("is not drawn for a scene outside StashDB", () => {
    dialogState.item = {
      endpoint: "https://javstash.org/graphql",
      scene: { id: "abc", title: "A", code: "C" },
    };
    expect(button(mount())).toBeNull();
  });

  it("is not drawn while the provider is not ready", () => {
    store.settings = { ...READY, whisparrEnabled: false };
    expect(button(mount())).toBeNull();
  });

  it("does not read the ledger before the settings land", () => {
    store.settings = {};
    expect(button(mount())).toBeNull();
    expect(api.downloadsForScenes).not.toHaveBeenCalled();
  });

  it("pushes an eligible scene and reads its row back", async () => {
    push.mockResolvedValue({ state: "requested", movie_id: "42" });
    api.downloadsForScenes
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([row({ status: "requested", progress: 0 })]);
    const container = mount();
    await waitFor(() => expect(button(container)).toBeTruthy());
    const action = button(container);
    expect(action?.textContent).toContain("Push to Whisparr");
    fireEvent.click(action as HTMLButtonElement);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(push).toHaveBeenCalledWith({
      endpoint: "https://stashdb.org/graphql",
      sceneId: "abc",
      title: "A scene",
      code: "ABC-1",
    });
    await waitFor(() =>
      expect(api.downloadsForScenes).toHaveBeenCalledWith([
        "https://stashdb.org/graphql:abc",
      ])
    );
  });

  it("links a row in flight to its downloads row", async () => {
    api.downloadsForScenes.mockResolvedValue([row()]);
    const container = mount();
    await waitFor(() => expect(button(container)).toBeTruthy());
    const action = button(container) as unknown as HTMLElement;
    expect(action.textContent).toContain("Downloading 45%");
    expect(action.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/downloads?source=https%3A%2F%2Fstashdb.org%2Fgraphql&q=abc"
    );
    expect(container.querySelector(".spinner-border")).not.toBeNull();
  });

  it("does not compete with a direct download", async () => {
    api.downloadsForScenes.mockResolvedValue([
      row({ provider: "qbittorrent", progress: 0.2 }),
    ]);
    const container = mount();
    await waitFor(() => expect(api.downloadsForScenes).toHaveBeenCalled());
    expect(button(container)).toBeNull();
  });

  it("links an owned scene's row as its state", async () => {
    dialogState.item = { ...SCENE, state: "owned" };
    api.downloadsForScenes.mockResolvedValue([
      row({ status: "imported", progress: 1, group: "completed" }),
    ]);
    const container = mount();
    await waitFor(() => expect(button(container)).toBeTruthy());
    const action = button(container) as unknown as HTMLElement;
    expect(action.textContent).toContain("Done");
    expect(action.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/downloads?source=https%3A%2F%2Fstashdb.org%2Fgraphql&q=abc"
    );
    expect(container.querySelector(".sdl-push-caret")).toBeNull();
    expect(container.querySelector(".spinner-border")).toBeNull();
  });

  it("disables the push on an owned scene without a row", async () => {
    dialogState.item = { ...SCENE, state: "owned" };
    api.downloadsForScenes.mockResolvedValue([]);
    const container = mount();
    await waitFor(() => expect(button(container)).toBeTruthy());
    const action = button(container) as HTMLButtonElement;
    // The movie is already in the library; the entry says so and does nothing.
    expect(action.disabled).toBe(true);
    expect(action.textContent).toContain("In library");
    // The same marker the search push uses for this state.
    expect(action.classList.contains("sdl-push-owned")).toBe(true);
    expect(container.querySelector(".sdl-push-caret")).toBeNull();
  });

  it("links a done row instead of importing it here", async () => {
    api.downloadsForScenes.mockResolvedValue([
      row({
        status: "done",
        progress: 0,
        group: "completed",
        import_enabled: 0,
      }),
    ]);
    const container = mount();
    await waitFor(() => expect(button(container)).toBeTruthy());
    const action = button(container) as unknown as HTMLElement;
    // Importing is the downloads page's action on the row, not this button's.
    expect(action.textContent).toContain("Done");
    expect(action.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/downloads?source="
    );
    expect(container.querySelector(".spinner-border")).toBeNull();
    expect(api.startImport).not.toHaveBeenCalled();
  });
});
