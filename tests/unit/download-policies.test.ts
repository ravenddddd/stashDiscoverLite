// @vitest-environment jsdom
/**
 * The policies dialog's scan path mapping.
 *
 * qBittorrent has a listing call, so its test runs at once. Transmission has
 * none: the button asks first, and confirming the dialog stores the pair as
 * entered — the badge then says so rather than claiming a test passed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import {
  clearNativeMessages,
  installNativeMessages,
} from "./helpers/native-messages";
import { installReactDom } from "./helpers/react-dom";

const probeApi = vi.hoisted(() => ({
  probeDownloadPath: vi.fn((..._args: unknown[]) => Promise.resolve({})),
}));
vi.mock("@/api/path-probe", () => ({
  probeDownloadPath: (...args: unknown[]) =>
    probeApi.probeDownloadPath(...args),
}));

const catalogApi = vi.hoisted(() => ({
  downloaderCategories: vi.fn(
    (): Promise<{
      categories: unknown[];
      defaultPath: string;
      version?: string;
    }> => Promise.resolve({ categories: [], defaultPath: "" })
  ),
}));
vi.mock("@/api/downloader", () => ({
  downloaderCategories: () => catalogApi.downloaderCategories(),
}));

const formApi = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));
vi.mock("@/features/settings/sections/form", () => ({
  useSettingsForm: () => ({
    settings: formApi.settings,
    loaded: true,
    save: () => undefined,
    saveMany: () => undefined,
    note: "",
  }),
}));

vi.mock("@/api/stash", () => ({
  callGQL: () => Promise.resolve({}),
}));
vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () => Promise.resolve([]),
}));

import { DownloadPoliciesSetting } from "@/features/settings/providers/download-policies";

function button(root: ParentNode, label: string): HTMLButtonElement | null {
  return (
    ([...root.querySelectorAll("button")].find(
      (node) => node.textContent === label
    ) as HTMLButtonElement | undefined) ?? null
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(settings: Record<string, unknown>): Promise<HTMLElement> {
  formApi.settings = settings;
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(DownloadPoliciesSetting)
    ).container;
  });
  // The dialog's groups, tags, sources and category list all arrive late.
  await flush();
  await act(async () => {
    button(container, "Edit policies…")?.click();
  });
  await flush();
  return container;
}

function inputByLabel(
  root: ParentNode,
  label: string
): HTMLInputElement | null {
  const field = [...root.querySelectorAll(".sdl-dialog-field")].find((node) =>
    node.querySelector("label")?.textContent?.trim().startsWith(label)
  );
  return (
    (field?.querySelector("input.input-control") as HTMLInputElement | null) ??
    null
  );
}

function dialogTitled(container: HTMLElement, title: string): Element | null {
  return (
    [...container.querySelectorAll(".modal.show")].find(
      (node) => node.querySelector(".modal-title")?.textContent === title
    ) ?? null
  );
}

function defaultPolicy(
  provider: string,
  pathFrom: string,
  pathTo: string
): string {
  return JSON.stringify([
    { id: "default", name: "Default", provider, pathFrom, pathTo },
  ]);
}

const QB = {
  downloaderType: "qbittorrent",
  downloadProfiles: defaultPolicy("qbittorrent", "/dl", "/download"),
};
const TRANSMISSION = {
  downloaderType: "transmission",
  downloadProfiles: defaultPolicy(
    "transmission",
    "/downloads",
    "/download/complete"
  ),
};

beforeEach(() => {
  setLocale("");
  installNativeMessages();
  probeApi.probeDownloadPath.mockReset();
  catalogApi.downloaderCategories.mockReset();
  catalogApi.downloaderCategories.mockResolvedValue({
    categories: [],
    defaultPath: "",
  });
  installReactDom();
});

afterEach(() => {
  clearNativeMessages();
  cleanup();
});

describe("the scan path mapping in the policies dialog", () => {
  it("names the downloader its policies belong to", async () => {
    const qb = await mount(QB);
    expect(dialogTitled(qb, "qBittorrent download policies")).not.toBeNull();
    cleanup();
    const transmission = await mount(TRANSMISSION);
    expect(
      dialogTitled(transmission, "Transmission download policies")
    ).not.toBeNull();
  });

  it("tests a qBittorrent pair after confirming the dialog", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [{ name: "hentai", savePath: "/dl/hentai" }],
      defaultPath: "/dl",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: true,
      provider: "qbittorrent",
      downloader_path: "/dl",
      stash_path: "/download",
    });
    const container = await mount(QB);

    await act(async () => {
      button(container, "Connection test")?.click();
    });
    // The test writes into the Stash-side folder, so it explains itself first.
    const ask = dialogTitled(container, "Test the path mapping");
    expect(ask).not.toBeNull();
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();

    await act(async () => {
      button(ask as Element, "Connection test")?.click();
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download", {
      downloaderPath: "/dl",
      skipTest: false,
    });
    expect(container.textContent).toContain("Connected");
  });

  it("can save a qBittorrent pair without the write test", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: false,
      provider: "qbittorrent",
      downloader_path: "/dl",
      stash_path: "/download",
    });
    const container = await mount(QB);

    await act(async () => {
      button(container, "Connection test")?.click();
    });
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    await act(async () => {
      button(ask, "Connect without the test")?.click();
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download", {
      downloaderPath: "/dl",
      skipTest: true,
    });
    expect(container.textContent).toContain("Connected");
    expect(button(container, "Save")?.disabled).toBe(false);
  });

  it("runs no test when the qBittorrent dialog is cancelled", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const container = await mount(QB);
    await act(async () => {
      button(container, "Connection test")?.click();
    });
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    await act(async () => {
      button(ask, "Cancel")?.click();
    });
    expect(dialogTitled(container, "Test the path mapping")).toBeNull();
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
  });

  it("asks before saving a Transmission pair unverified", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/downloads",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: false,
      provider: "transmission",
      downloader_path: "/downloads",
      stash_path: "/download/complete",
    });
    const container = await mount(TRANSMISSION);

    await act(async () => {
      button(container, "Connection test")?.click();
    });
    // Pressing the button only explains; nothing is sent yet.
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
    const ask = dialogTitled(container, "Test the path mapping");
    expect(ask).not.toBeNull();
    // No listing call means no verified option: the unverified pair is all
    // this provider can offer.
    expect(button(ask as Element, "Connection test")).toBeNull();

    await act(async () => {
      button(ask as Element, "Connect without the test")?.click();
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith(
      "/download/complete",
      { downloaderPath: "/downloads", skipTest: true }
    );
    // The badge says the pair was skipped, not that a test passed.
    expect(container.textContent).toContain("Connected");
  });

  it("shows a stored qBittorrent pair as saved without testing it", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const container = await mount(QB);
    expect(container.textContent).toContain("Connected");
    expect(button(container, "Save")?.disabled).toBe(false);
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
  });

  it("disables the sequential switches on an older qBittorrent", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
      version: "v4.0.6",
    });
    const container = await mount(QB);
    expect(
      (container.querySelector("#sdl-dp-seq") as HTMLInputElement).disabled
    ).toBe(true);
    expect(
      (container.querySelector("#sdl-dp-first") as HTMLInputElement).disabled
    ).toBe(true);
  });

  it("keeps them on for 4.1+ or an unknown version", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
      version: "v4.6.2",
    });
    const container = await mount(QB);
    expect(
      (container.querySelector("#sdl-dp-seq") as HTMLInputElement).disabled
    ).toBe(false);
    expect(
      (container.querySelector("#sdl-dp-first") as HTMLInputElement).disabled
    ).toBe(false);

    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const unknown = await mount(QB);
    expect(
      (unknown.querySelector("#sdl-dp-seq") as HTMLInputElement).disabled
    ).toBe(false);
  });

  it("keeps a stored Transmission pair saved until its directory changes", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/downloads",
    });
    const container = await mount(TRANSMISSION);
    expect(container.textContent).toContain("Connected");
    expect(button(container, "Save")?.disabled).toBe(false);

    const dir = inputByLabel(
      container,
      "Download directory"
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(dir, { target: { value: "/other" } });
    });
    expect(container.textContent).toContain("Not tested");
    expect(button(container, "Save")?.disabled).toBe(true);

    await act(async () => {
      fireEvent.change(dir, { target: { value: "" } });
    });
    expect(container.textContent).toContain("Connected");
    expect(button(container, "Save")?.disabled).toBe(false);
  });

  it("does not let a failed test look like the saved pair", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: false,
      error: "missing",
    });
    const container = await mount(QB);
    expect(container.textContent).toContain("Connected");

    await act(async () => {
      button(container, "Connection test")?.click();
    });
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    await act(async () => {
      button(ask, "Connection test")?.click();
    });
    await flush();

    expect(container.textContent).toContain("No connection");
    expect(button(container, "Save")?.disabled).toBe(true);
    // A vanished folder and a file in its place read the same way now.
    expect(
      container.querySelector('[aria-label*="cannot access"]')
    ).not.toBeNull();
  });

  it("treats a pair outside the library as a failure, not a pass", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: true,
      warning: "not_in_library",
      downloader_path: "/dl",
      stash_path: "/download",
      stashes: ["/data"],
    });
    const container = await mount(QB);

    await act(async () => {
      button(container, "Connection test")?.click();
    });
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    await act(async () => {
      button(ask, "Connection test")?.click();
    });
    await flush();

    // Visible to both sides is not enough: the scan would find nothing there.
    expect(container.textContent).toContain("No connection");
    expect(button(container, "Save")?.disabled).toBe(true);
    expect(
      container.querySelector('[aria-label*="not inside any of Stash"]')
    ).not.toBeNull();
  });

  it("keeps the saved pair when the category list cannot be read", async () => {
    catalogApi.downloaderCategories.mockRejectedValue(new Error("down"));
    const container = await mount(QB);
    expect(container.textContent).toContain("Connected");
    expect(button(container, "Save")?.disabled).toBe(false);
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
  });

  it("guards an importing policy whose pair is half-set", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const container = await mount({
      downloaderType: "qbittorrent",
      downloadProfiles: JSON.stringify([
        {
          id: "default",
          name: "Default",
          provider: "qbittorrent",
          pathFrom: "/dl",
          pathTo: "",
          downloadOnly: false,
        },
      ]),
    });
    expect(container.textContent).toContain("Not tested");
    expect(button(container, "Save")?.disabled).toBe(true);
  });

  it("opens the empty built-in as download-only and saves it", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const container = await mount({
      downloaderType: "qbittorrent",
      downloadProfiles: "[]",
    });
    const only = container.querySelector(
      "#sdl-dp-download-only"
    ) as HTMLInputElement;
    expect(only.checked).toBe(true);
    // Nothing import-related is offered: no mapping, group or tags.
    expect(container.textContent).not.toContain("Scan path mapping");
    expect(container.textContent).not.toContain("Add groups after import");
    expect(container.textContent).not.toContain("Add tags after import");
    expect(button(container, "Save")?.disabled).toBe(false);
  });

  it("reveals the import half and its guard when the switch is turned off", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [],
      defaultPath: "/dl",
    });
    const container = await mount({
      downloaderType: "qbittorrent",
      downloadProfiles: "[]",
    });
    const only = container.querySelector(
      "#sdl-dp-download-only"
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.click(only);
    });
    await flush();
    expect(container.textContent).toContain("Scan path mapping");
    expect(container.textContent).toContain("Add groups after import");
    // No Stash-side path yet, so the importing policy cannot be saved.
    expect(button(container, "Save")?.disabled).toBe(true);
  });

  it("tests a changed qBittorrent category before saving again", async () => {
    catalogApi.downloaderCategories.mockResolvedValue({
      categories: [{ name: "hentai", savePath: "/dl/hentai" }],
      defaultPath: "/dl",
    });
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: true,
      downloader_path: "/dl/hentai",
      stash_path: "/download",
    });
    const container = await mount(QB);
    const select = container.querySelector(
      "select.input-control"
    ) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(select, { target: { value: "hentai" } });
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download", {
      downloaderPath: "/dl/hentai",
      skipTest: false,
    });
    expect(button(container, "Save")?.disabled).toBe(false);
  });

  it("lets the dialog be dismissed without saving anything", async () => {
    const container = await mount(TRANSMISSION);
    await act(async () => {
      button(container, "Connection test")?.click();
    });
    const ask = dialogTitled(container, "Test the path mapping") as Element;
    await act(async () => {
      button(ask, "Cancel")?.click();
    });
    expect(dialogTitled(container, "Test the path mapping")).toBeNull();
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
  });
});
