// @vitest-environment jsdom
/**
 * The provider rows' Settings… button belongs to a provider that is on.
 *
 * With the row set to Off there is nothing to configure, so the button hides
 * with the row's other fields; the select stays as the way back on. Each
 * button follows its own row's switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";

const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    pluginSettingsSnapshot: () => store.settings,
    readPluginSettings: () => Promise.resolve(store.settings),
    subscribePluginSettings: () => () => undefined,
    writePluginSettings: () => Promise.resolve(),
  };
});

// The row's own pieces are not the subject: this is the section's wiring.
vi.mock("@/features/settings/sources/indexer-status", () => ({
  IndexerStatus: () => null,
}));
vi.mock("@/features/settings/sources/downloader-status", () => ({
  DownloaderStatus: () => null,
}));
vi.mock("@/features/settings/sections/whisparr", () => ({
  WhisparrSettings: () => null,
}));

import { ProviderSettingsSection } from "@/features/settings/sections/providers";

const OFF = {
  indexerType: "jackett",
  jackettUrl: "http://jackett.test:9117",
  jackettApiKey: "k",
  indexerEnabled: false,
  downloaderType: "qbittorrent",
  qbittorrentUrl: "http://qb.test:8080",
  downloaderEnabled: false,
};

function mount(settings: Record<string, unknown>): HTMLElement {
  store.settings = settings;
  return render(React.createElement(ProviderSettingsSection)).container;
}

/** Each provider row's own Settings… button, absent while the row is off. */
function rowButtons(container: HTMLElement): Array<string | null> {
  return [...container.querySelectorAll(".sdl-dp-setting-controls")].map(
    (row) => row.querySelector("button")?.textContent ?? null
  );
}

beforeEach(() => {
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("the provider rows' Settings button", () => {
  it("hides while both providers are off", () => {
    expect(rowButtons(mount(OFF))).toEqual([null, null]);
  });

  it("follows the indexer's own switch", () => {
    expect(rowButtons(mount({ ...OFF, indexerEnabled: true }))).toEqual([
      "Settings…",
      null,
    ]);
  });

  it("follows the downloader's own switch", () => {
    expect(rowButtons(mount({ ...OFF, downloaderEnabled: true }))).toEqual([
      null,
      "Settings…",
    ]);
  });

  it("shows one per provider that is on", () => {
    expect(
      rowButtons(
        mount({ ...OFF, indexerEnabled: true, downloaderEnabled: true })
      )
    ).toEqual(["Settings…", "Settings…"]);
  });
});
