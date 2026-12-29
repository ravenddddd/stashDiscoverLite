// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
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

const drag = vi.hoisted(() => ({
  onEnd: null as
    | null
    | ((event: { oldIndex?: number; newIndex?: number }) => void),
}));
vi.mock("sortablejs", () => ({
  default: {
    create: (_host: Element, options: { onEnd?: typeof drag.onEnd }) => {
      drag.onEnd = options.onEnd ?? null;
      return { destroy() {} };
    },
  },
}));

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
  drag.onEnd = null;
  store.writes = [];
  check.mockReset();
  callGQL.mockReset();
  callGQL.mockResolvedValue({});
  toast.mockReset();
  installReactDom();
  setLocale("");
  setDiscoverBridge({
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
    expect(whisparrCheckTip(OK as never)).toBe("Version: Whisparr 3.6.6");
    expect(whisparrCheckTip(null)).toBe("");
    expect(
      whisparrCheckTip({
        state: "fail",
        detail: { code: "common.keyRejected", params: { status: 401 } },
      })
    ).toContain("Reason: HTTP 401: API key rejected");
    const multiple = whisparrCheckTip({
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
    } as never);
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
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const options = [...container.querySelectorAll("option")].map(
      (option) => option.textContent
    );
    expect(options).toContain("HD");
    expect(options).toContain("/data/whisparr");
    expect(options).not.toContain("/data/whisparr (Default)");
    expect(container.querySelector(".sdl-root-default")?.textContent).toBe(
      "(Default)"
    );
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://whisparr.test:6969",
        apiKey: "k",
        qualityProfileId: "",
        roots: [],
        connectionOnly: true,
      })
    );
    expect(button(container, "Save").disabled).toBe(true);
  });

  it("hides the import defaults until the connection succeeds", async () => {
    applySettings({});
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    expect(container.querySelector("#sdl-wr-download-only")).toBeNull();
    fireEvent.change(container.querySelector("#sdl-wr-url") as Element, {
      target: { value: "http://new.test:6969" },
    });
    fireEvent.change(container.querySelector("#sdl-wr-key") as Element, {
      target: { value: "new-key" },
    });
    expect(check).not.toHaveBeenCalled();
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://new.test:6969",
        apiKey: "new-key",
        connectionOnly: true,
      })
    );
    expect(button(container, "Save").disabled).toBe(true);
    expect(container.textContent).toContain("Setup incomplete");
  });

  it("shows setup incomplete until the required defaults are filled", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrQualityProfileId: "",
    });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.textContent).toContain("Setup incomplete")
    );
    const profile = [...container.querySelectorAll("select")].find((node) =>
      [...node.options].some((option) => option.textContent === "HD")
    ) as HTMLSelectElement;
    fireEvent.change(profile, { target: { value: "1" } });
    await waitFor(() => expect(profile.value).toBe("1"));
    expect(container.textContent).toContain("Setup incomplete");
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(container.textContent).toContain("Connected"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
  });

  it("keeps one placeholder root row and disables adding while it is empty", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrRoots: "[]",
    });
    check.mockResolvedValue({
      ...OK,
      root_folders: [{ path: "/data/whisparr" }, { path: "/data/second" }],
    });
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    const rows = (): HTMLElement[] => [
      ...container.querySelectorAll<HTMLElement>(
        ".sdl-dialog-rows .sdl-dialog-row"
      ),
    ];
    const add = (): HTMLButtonElement => button(container, "Add root folder");
    await waitFor(() => expect(rows().length).toBe(1));
    expect(rows()[0]?.querySelector("select")?.value).toBe("");
    expect(add().disabled).toBe(true);
    expect(button(container, "Connection test").disabled).toBe(true);
    fireEvent.change(rows()[0]?.querySelector("select") as Element, {
      target: { value: "/data/whisparr" },
    });
    await waitFor(() => expect(add().disabled).toBe(false));
    expect(button(container, "Connection test").disabled).toBe(false);
    fireEvent.click(add());
    await waitFor(() => expect(rows().length).toBe(2));
    expect(rows()[1]?.querySelector("select")?.value).toBe("");
    expect(add().disabled).toBe(true);
    expect(button(container, "Connection test").disabled).toBe(true);
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.change(rows()[1]?.querySelector("select") as Element, {
      target: { value: "/data/second" },
    });
    await waitFor(() => expect(add().disabled).toBe(true));
    expect(button(container, "Connection test").disabled).toBe(false);
    fireEvent.click(
      rows()[1]?.querySelector('button[aria-label="Remove"]') as Element
    );
    await waitFor(() => expect(rows().length).toBe(1));
    fireEvent.click(
      rows()[0]?.querySelector('button[aria-label="Remove"]') as Element
    );
    await waitFor(() =>
      expect(rows()[0]?.querySelector("select")?.value).toBe("")
    );
    expect(rows().length).toBe(1);
  });

  it("clears the Stash-side path when the root changes", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue({
      ...OK,
      root_folders: [{ path: "/data/whisparr" }, { path: "/data/second" }],
    });
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const row = container.querySelector(
      ".sdl-dialog-rows .sdl-dialog-row"
    ) as HTMLElement;
    const path = (): HTMLInputElement =>
      row.querySelector(
        'input[placeholder="Stash-side path"]'
      ) as HTMLInputElement;
    expect(path().value).toBe("/data");
    fireEvent.change(row.querySelector("select") as Element, {
      target: { value: "/data/second" },
    });
    await waitFor(() => expect(path().value).toBe(""));
  });

  it("reconnects when the connection fields change", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const url = container.querySelector("#sdl-wr-url") as HTMLInputElement;
    fireEvent.change(url, { target: { value: "http://other.test:6969" } });
    await waitFor(() => expect(container.textContent).toContain("Not tested"));
    expect(container.querySelector("#sdl-wr-download-only")).toBeNull();
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    expect(button(container, "Save").disabled).toBe(true);
    expect(check).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: "http://other.test:6969",
        connectionOnly: true,
      })
    );
  });

  it("enables Save only after a passing full check", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    expect(dialogTitled(container, "Test the path mapping")).toBeNull();
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        qualityProfileId: "1",
        roots: [{ root: "/data/whisparr", stashPath: "/data", probe: true }],
        downloadOnly: false,
      })
    );
    check.mockClear();
    fireEvent.click(button(container, "Save"));
    await waitFor(() =>
      expect(store.writes.some((patch) => patch.whisparrUrl)).toBe(true)
    );
    expect(check).not.toHaveBeenCalled();
  });

  it("saves download-only settings without a Stash path mapping", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrDownloadOnly: true,
      whisparrRoots: JSON.stringify([
        { root: "/data/whisparr", stashPath: "" },
      ]),
    });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    expect(button(container, "Save").disabled).toBe(true);
    expect(
      (container.querySelector("#sdl-wr-download-only") as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(
      container.querySelector('input[placeholder="Stash-side path"]')
    ).toBeNull();
    expect(
      container.querySelector(".sdl-dialog-row button[aria-pressed]")
    ).toBeNull();
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        downloadOnly: true,
      })
    );
    check.mockClear();
    fireEvent.click(button(container, "Save"));
    await waitFor(() =>
      expect(
        store.writes.some((patch) => patch.whisparrDownloadOnly === true)
      ).toBe(true)
    );
    expect(check).not.toHaveBeenCalled();
  });

  it("toggles the path probe for one mapping and saves it", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const row = container.querySelector(
      ".sdl-dialog-rows .sdl-dialog-row"
    ) as HTMLElement;
    const toggle = row.querySelector(
      "button[aria-pressed]"
    ) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.getAttribute("title")).toBe(
      "Path test on; click to skip (right-click for help)"
    );
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute("aria-pressed")).toBe("false")
    );
    expect(toggle.getAttribute("title")).toBe(
      "Path test skipped; click to enable (right-click for help)"
    );
    check.mockClear();
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    expect(dialogTitled(container, "Test the path mapping")).toBeNull();
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        roots: [{ root: "/data/whisparr", stashPath: "/data", probe: false }],
      })
    );
    fireEvent.click(button(container, "Save"));
    await waitFor(() =>
      expect(store.writes.some((patch) => patch.whisparrRoots)).toBe(true)
    );
    const patch = store.writes.find((entry) => entry.whisparrRoots);
    expect(JSON.parse(String(patch?.whisparrRoots))).toEqual([
      { root: "/data/whisparr", stashPath: "/data", probe: false },
    ]);
  });

  it("enables drag reordering of the root rows after connecting", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrRoots: JSON.stringify([
        { root: "/data/whisparr", stashPath: "/data", probe: true },
        { root: "/data/second", stashPath: "/data/second", probe: true },
      ]),
    });
    check.mockResolvedValue({
      ...OK,
      root_folders: [{ path: "/data/whisparr" }, { path: "/data/second" }],
    });
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() => expect(drag.onEnd).not.toBeNull());
    act(() => drag.onEnd?.({ oldIndex: 0, newIndex: 1 }));
    const rows = [
      ...container.querySelectorAll(".sdl-dialog-rows .sdl-dialog-row"),
    ];
    expect(
      rows.map(
        (row) => (row.querySelector("select") as HTMLSelectElement).value
      )
    ).toEqual(["/data/second", "/data/whisparr"]);
  });

  it("runs the card check according to the saved path probe settings", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrRoots: JSON.stringify([
        { root: "/data/whisparr", stashPath: "/data", probe: true },
        { root: "/data/second", stashPath: "/data/second", probe: false },
      ]),
    });
    check.mockResolvedValue(OK);
    mount();
    await waitFor(() => expect(check).toHaveBeenCalled());
    const args = check.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(args.roots).toEqual([
      { root: "/data/whisparr", stashPath: "/data", probe: true },
      { root: "/data/second", stashPath: "/data/second", probe: false },
    ]);
    expect(args.skipTest).toBeUndefined();
  });

  it("explains the path test from the toggle's context menu", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const toggle = container.querySelector(
      ".sdl-dialog-row button[aria-pressed]"
    ) as HTMLButtonElement;
    fireEvent.contextMenu(toggle);
    const help = dialogTitled(container, "Path test help") as Element;
    expect(help).not.toBeNull();
    expect(help.textContent).toContain("writes a temporary file");
    expect(help.textContent).toContain("Whisparr");
    fireEvent.click(button(help, "Close"));
    expect(dialogTitled(container, "Path test help")).toBeNull();
  });

  it("restores a skipped path probe from the stored mapping", async () => {
    applySettings({
      ...CONFIGURED,
      whisparrRoots: JSON.stringify([
        { root: "/data/whisparr", stashPath: "/data", probe: false },
      ]),
    });
    check.mockResolvedValue(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );
    const toggle = container.querySelector(
      ".sdl-dialog-row button[aria-pressed]"
    ) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("title")).toBe(
      "Path test skipped; click to enable (right-click for help)"
    );
    fireEvent.click(
      container.querySelector(
        '.sdl-dialog-row button[aria-label="Remove"]'
      ) as Element
    );
    await waitFor(() =>
      expect(
        (container.querySelector(".sdl-dialog-row select") as HTMLSelectElement)
          .value
      ).toBe("")
    );
    const reset = container.querySelector(
      ".sdl-dialog-row button[aria-pressed]"
    ) as HTMLButtonElement;
    expect(reset.getAttribute("aria-pressed")).toBe("true");
  });

  it("binds the answer to the values it tested", async () => {
    applySettings({ ...CONFIGURED });
    check.mockResolvedValueOnce(OK);
    const container = mount();
    fireEvent.click(button(container, "Settings…"));
    await waitFor(() =>
      expect(container.querySelector("#sdl-wr-download-only")).not.toBeNull()
    );

    let finish!: (value: unknown) => void;
    check.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    fireEvent.click(button(container, "Connection test"));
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
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        roots: [{ root: "/data/whisparr", stashPath: "/data", probe: true }],
      })
    );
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
});
