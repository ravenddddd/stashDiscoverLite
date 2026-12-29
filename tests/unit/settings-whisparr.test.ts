// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale } from "@/lib/i18n";
import { setDiscoverBridge } from "@/stores/discover-bridge";

const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  writes: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(store.settings),
    writePluginSettings: (patch: Record<string, unknown>) => {
      store.writes.push(patch);
      store.settings = { ...store.settings, ...patch };
      actual.usePluginSettingsStore.setState({ settings: store.settings });
      return Promise.resolve();
    },
    settingFlag: (value: unknown, fallback: boolean) => {
      if (typeof value === "boolean") return value;
      const text = String(value ?? "")
        .trim()
        .toLowerCase();
      if (!text) return fallback;
      return ["true", "1", "yes", "on"].includes(text);
    },
  };
});

const check = vi.hoisted(() => vi.fn());
vi.mock("@/api/whisparr", () => ({ whisparrCheck: check }));

const callGQL = vi.hoisted(() => vi.fn());
vi.mock("@/api/stash", () => ({ callGQL }));

import { usePluginSettingsStore } from "@/config/plugin-settings";
import { whisparrCheckTip } from "@/config/whisparr";
import { WhisparrSettings } from "@/features/settings/sections/whisparr";

const CONFIGURED = {
  whisparrUrl: "http://whisparr.test:6969",
  whisparrApiKey: "k",
  whisparrEnabled: true,
  whisparrQualityProfileId: "1",
  whisparrRoots: JSON.stringify([
    { root: "/data/whisparr", stashPath: "/data" },
  ]),
  whisparrMovieTagIds: "[]",
  whisparrTagIds: "[]",
};

const OK = {
  state: "ok",
  version: "3.6.6",
  quality_profiles: [{ id: 1, name: "HD" }],
  root_folders: [{ path: "/data/whisparr" }],
  tags: [{ id: 3, label: "stashdiscover" }],
  mappings: [
    {
      root: "/data/whisparr",
      path: "/data",
      exists: true,
      in_library: true,
    },
  ],
};

const toast = vi.fn();

function applySettings(settings: Record<string, unknown>): void {
  store.settings = settings;
  usePluginSettingsStore.setState({ settings });
}

beforeEach(() => {
  applySettings({});
  store.writes = [];
  check.mockReset();
  callGQL.mockReset();
  callGQL.mockResolvedValue({});
  toast.mockReset();
  installReactDom();
  setLocale("");
  setDiscoverBridge({
    boxes: () => [],
    setBoxes: () => undefined,
    reload: () => undefined,
    toast,
  });
});

afterEach(cleanup);

function mount(): HTMLElement {
  return render(React.createElement(WhisparrSettings)).container;
}

function button(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === text
  );
  if (!found) {
    throw new Error(`missing button: ${text}`);
  }
  return found as HTMLButtonElement;
}

function dialogTitled(container: HTMLElement, title: string): Element | null {
  return (
    [...container.querySelectorAll(".modal.show")].find(
      (node) => node.querySelector(".modal-title")?.textContent === title
    ) ?? null
  );
}

describe("the Whisparr status tooltip", () => {
  it("says the version and mapping count, or the failure reason", () => {
    expect(whisparrCheckTip(OK as never, false)).toBe(
      "Version: Whisparr 3.6.6"
    );
    expect(whisparrCheckTip(null, true)).toBe("");
    expect(
      whisparrCheckTip(
        {
          state: "fail",
          detail: { code: "common.keyRejected", params: { status: 401 } },
        },
        false
      )
    ).toContain("Reason: HTTP 401: API key rejected");
    const multiple = whisparrCheckTip(
      {
        state: "fail",
        detail: [
          {
            code: "whisparr.mappingMissingPath",
            params: { root: "/data/first", path: "/stash/first" },
          },
          {
            code: "whisparr.mappingNotVisible",
            params: { root: "/data/second", path: "/stash/second" },
          },
        ],
      } as never,
      false
    );
    expect(multiple).toContain("/data/first");
    expect(multiple).toContain("/stash/second");
  });
});

describe("the Whisparr card", () => {
  it("draws the badge, the settings button and the switch in that order", () => {
    const container = mount();
    const row = container.querySelector(".sdl-dp-setting-controls");
    expect(row).not.toBeNull();
    const children = [...(row?.children ?? [])].map((child) =>
      child.textContent?.trim()
    );
    expect(children).toEqual(["Off", "Settings…", ""]);
  });

  it("opens the editor and fills it from the check", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-url")).not.toBeNull()
    );
    const options = [...container.querySelectorAll("option")].map(
      (option) => option.textContent
    );
    expect(options).toContain("HD");
    expect(options).toContain("/data/whisparr");
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://whisparr.test:6969",
        apiKey: "k",
        qualityProfileId: "1",
        roots: [{ root: "/data/whisparr", stashPath: "/data" }],
      })
    );
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
  });

  it("marks the answer stale when a checked field changes", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    const url = container.querySelector("#sdl-wr-url") as HTMLInputElement;
    fireEvent.change(url, { target: { value: "http://other.test:6969" } });
    await waitFor(() => expect(container.textContent).toContain("Not tested"));
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.click(button(container, "Connection test"));
    const ask = dialogTitled(container, "Test the path mapping");
    expect(ask).not.toBeNull();
    fireEvent.click(button(ask as Element, "Connection test"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
  });

  it("binds the answer to the values it tested", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValueOnce(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));

    let finish!: (value: unknown) => void;
    check.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    fireEvent.click(button(container, "Connection test"));
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    fireEvent.click(button(ask, "Connection test"));
    // The reader edits the endpoint while the test is running.
    fireEvent.change(container.querySelector("#sdl-wr-url") as Element, {
      target: { value: "http://other.test:6969" },
    });
    finish(OK);
    await waitFor(() =>
      expect(button(container, "Connection test").disabled).toBe(false)
    );

    // The answer belongs to the old endpoint: the new one is untested.
    expect(button(container, "Save").disabled).toBe(true);
    expect(container.textContent).toContain("Not tested");
  });

  it("toasts the reason a manual test failed", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue({
      state: "fail",
      detail: { code: "common.keyRejected", params: { status: 401 } },
    });
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    fireEvent.click(button(container, "Connection test"));
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    fireEvent.click(button(ask, "Connection test"));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const calls = toast.mock.calls;
    const [message, options] = calls[calls.length - 1] ?? [];
    expect(String(message)).toContain("Connection check failed");
    expect(String(message)).toContain("API key rejected");
    expect(options).toEqual({ variant: "danger" });
  });

  it("turns on only after a passing check", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue({ state: "fail" });
    const container = mount();
    await waitFor(() => {
      const input = container.querySelector(
        "#sdl-whisparr-enabled"
      ) as HTMLInputElement;
      expect(input).not.toBeNull();
    });
    const input = container.querySelector(
      "#sdl-whisparr-enabled"
    ) as HTMLInputElement;
    applySettings({ ...CONFIGURED, whisparrEnabled: false });
    fireEvent.click(input);
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(store.writes.some((patch) => patch.whisparrEnabled === true)).toBe(
      false
    );

    check.mockResolvedValue(OK);
    fireEvent.click(input);
    await waitFor(() =>
      expect(store.writes.some((patch) => patch.whisparrEnabled === true)).toBe(
        true
      )
    );
  });

  it("explains the probe first and can connect without it", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    check.mockClear();

    fireEvent.click(button(container, "Connection test"));
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    expect(ask).not.toBeNull();
    expect(ask.textContent).toContain("writes a temporary file");
    expect(check).not.toHaveBeenCalled();

    fireEvent.click(button(ask, "Connect without the test"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({ skipTest: true })
    );
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
  });

  it("runs the probe only after confirming it", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    check.mockClear();

    fireEvent.click(button(container, "Connection test"));
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    fireEvent.click(button(ask, "Connection test"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({ skipTest: false })
    );
  });
});
