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

import { ImportPathSetting } from "@/features/settings/import-path";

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

beforeEach(() => {
  setLocale("");
  probeApi.probeDownloadPath.mockReset();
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
    expect(probeApi.probeDownloadPath).toHaveBeenCalledWith("/download");
    expect(onSave).toHaveBeenCalledWith("qbittorrentImportFrom", "/downloads");
    expect(onSave).toHaveBeenCalledWith("qbittorrentImportTo", "/download");
    expect(container.textContent).toContain("Connected");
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
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain("library paths");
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
    expect(container.textContent).toContain("/nope");
    expect(container.textContent).toContain("cannot see");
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
    expect(container.textContent).toContain("directory listing");
  });
});
