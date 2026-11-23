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
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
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
    (): Promise<{ categories: unknown[]; defaultPath: string }> =>
      Promise.resolve({ categories: [], defaultPath: "" })
  ),
}));
vi.mock("@/api/catalog", () => ({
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
vi.mock("@/config/boxes", () => ({
  getStashBoxes: () => Promise.resolve([]),
}));

import { DownloadPoliciesSetting } from "@/features/settings/download-policies";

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

function dialogTitled(container: HTMLElement, title: string): Element | null {
  return (
    [...container.querySelectorAll(".modal.show")].find(
      (node) => node.querySelector(".modal-title")?.textContent === title
    ) ?? null
  );
}

const QB = {
  downloaderType: "qbittorrent",
  qbittorrentImportFrom: "/dl",
  qbittorrentImportTo: "/download",
};
const TRANSMISSION = {
  downloaderType: "transmission",
  transmissionImportFrom: "/downloads",
  transmissionImportTo: "/download/complete",
};

beforeEach(() => {
  setLocale("");
  probeApi.probeDownloadPath.mockReset();
  catalogApi.downloaderCategories.mockReset();
  catalogApi.downloaderCategories.mockResolvedValue({
    categories: [],
    defaultPath: "",
  });
  installReactDom();
});

afterEach(() => {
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

  it("tests a qBittorrent pair as soon as the button is pressed", async () => {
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
      button(container, "Test")?.click();
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download", {
      downloaderPath: "/dl",
      skipTest: false,
    });
    expect(dialogTitled(container, "Skip the test")).toBeNull();
    expect(container.textContent).toContain("Saved");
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
      button(container, "Test")?.click();
    });
    // Pressing the button only explains; nothing is sent yet.
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
    const ask = dialogTitled(container, "Skip the test");
    expect(ask).not.toBeNull();

    await act(async () => {
      button(ask as Element, "Save without the test")?.click();
    });
    await flush();

    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith(
      "/download/complete",
      { downloaderPath: "/downloads", skipTest: true }
    );
    // The badge says the pair was skipped, not that a test passed.
    expect(container.textContent).toContain("Skipped");
  });

  it("lets the dialog be dismissed without saving anything", async () => {
    const container = await mount(TRANSMISSION);
    await act(async () => {
      button(container, "Test")?.click();
    });
    const ask = dialogTitled(container, "Skip the test") as Element;
    await act(async () => {
      button(ask, "Cancel")?.click();
    });
    expect(dialogTitled(container, "Skip the test")).toBeNull();
    expect(probeApi.probeDownloadPath).not.toHaveBeenCalled();
  });
});
