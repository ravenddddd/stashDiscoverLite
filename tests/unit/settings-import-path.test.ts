// @vitest-environment jsdom
/**
 * The import path mapping row: the test proves a pair before it is saved, and
 * every failure says what to look at.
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
const toastApi = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => toastApi.toast(...args),
}));

import { ImportPathSetting } from "@/features/settings/import/import-path";

async function mount(
  provider = "qbittorrent",
  stashPath = "/download"
): Promise<{ container: HTMLElement; onSave: ReturnType<typeof vi.fn> }> {
  const onSave = vi.fn();
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(ImportPathSetting, {
        provider,
        stashPath,
        mappedFrom: "",
        onSave,
      })
    ).container;
  });
  return { container, onSave };
}

function button(
  container: HTMLElement,
  label: string
): HTMLButtonElement | null {
  return (
    ([...container.querySelectorAll("button")].find(
      (node) => node.textContent === label
    ) as HTMLButtonElement | undefined) ?? null
  );
}

/** The row's button opens the explanation; the modal's button runs it. */
async function answerDialog(label = "Test"): Promise<void> {
  const modal = document.querySelector(".modal.show");
  const target = [...(modal?.querySelectorAll("button") ?? [])].find(
    (node) => node.textContent === label
  );
  await act(async () => {
    (target as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  setLocale("");
  probeApi.probeDownloadPath.mockReset();
  toastApi.toast.mockReset();
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("the import path mapping row", () => {
  it("saves both prefixes once the marker comes back", async () => {
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      provider: "qbittorrent",
      downloader_path: "/downloads",
      stash_path: "/download",
    });
    const { container, onSave } = await mount();
    await act(async () => {
      button(container, "Test")?.click();
      await Promise.resolve();
    });
    await answerDialog();
    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download");
    expect(onSave).toHaveBeenCalledWith("qbittorrentImportFrom", "/downloads");
    expect(onSave).toHaveBeenCalledWith("qbittorrentImportTo", "/download");
    // A clean pass is silent: the state tag and the pair already say it.
    expect(toastApi.toast).not.toHaveBeenCalled();
  });

  it("warns when the folder is visible but not in a library", async () => {
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      provider: "qbittorrent",
      downloader_path: "/downloads",
      stash_path: "/data",
      stashes: ["data"],
      in_library: false,
      warning: "not_in_library",
    });
    const { container, onSave } = await mount("qbittorrent", "/data");
    await act(async () => {
      button(container, "Test")?.click();
      await Promise.resolve();
    });
    await answerDialog();
    expect(onSave).not.toHaveBeenCalled();
    expect(String(toastApi.toast.mock.calls[0]?.[0])).toContain(
      "library paths"
    );
  });

  it("says a folder Stash cannot see is missing", async () => {
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: false,
      error: "missing",
      stash_path: "/nope",
    });
    const { container } = await mount("qbittorrent", "/nope");
    await act(async () => {
      button(container, "Test")?.click();
      await Promise.resolve();
    });
    await answerDialog();
    const said = String(toastApi.toast.mock.calls[0]?.[0]);
    expect(said).toContain("/nope");
    expect(said).toContain("cannot see");
  });

  it("says when the downloader cannot verify at all", async () => {
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: false,
      error: "unsupported",
      provider: "transmission",
    });
    const { container } = await mount("transmission", "/download");
    await act(async () => {
      button(container, "Test")?.click();
      await Promise.resolve();
    });
    await answerDialog();
    expect(String(toastApi.toast.mock.calls[0]?.[0])).toContain(
      "directory listing"
    );
  });

  it("saves a pair without the marker when asked to", async () => {
    probeApi.probeDownloadPath.mockResolvedValue({
      ok: true,
      tested: false,
      provider: "qbittorrent",
      downloader_path: "/downloads",
      stash_path: "/download",
    });
    const { container, onSave } = await mount();
    await act(async () => {
      button(container, "Test")?.click();
      await Promise.resolve();
    });
    await answerDialog("Connect without the test");
    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download", {
      skipTest: true,
    });
    expect(onSave).toHaveBeenCalledWith("qbittorrentImportTo", "/download");
    expect(toastApi.toast).not.toHaveBeenCalled();
  });
});
