// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { ScraperChainSection } from "@/features/settings/scrapers";
import { installOverlayStubs } from "./helpers/overlay-stubs";

vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

const chain = vi.hoisted(() => ({
  rules: [
    {
      id: "r18",
      name: "R18.dev",
      order: 10,
      enabled: true,
      shots: {
        cache: "auto",
        hosts: ["pics.dmm.co.jp"],
        sample: "https://pics.dmm.co.jp/a.jpg",
      },
      trailer: { hosts: ["dmm.co.jp"] },
    },
    {
      id: "data18",
      name: "DATA18",
      order: 20,
      enabled: true,
      shots: { cache: "always", hosts: ["dt18.com"], sample: "" },
      trailer: { hosts: ["dt18.com"] },
    },
  ],
}));

const api = vi.hoisted(() => {
  const backend = {
    "pics.dmm.co.jp": { ok: true, status: 200 },
    "dmm.co.jp": { ok: false, status: 0 },
    "dt18.com": { ok: true, status: 403 },
  };
  return {
    backend,
    scraperCheck: vi.fn((..._args: unknown[]) => Promise.resolve(backend)),
  };
});

vi.mock("@/api/scrapers", () => ({
  scraperRules: () => Promise.resolve(chain.rules),
  scraperCheck: (...args: unknown[]) => api.scraperCheck(...args),
}));

const settingsApi = vi.hoisted(() => ({
  read: {} as Record<string, unknown>,
  write: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(settingsApi.read),
    writePluginSetting: (...args: unknown[]) => settingsApi.write(...args),
  };
});

const chainApi = vi.hoisted(() => ({
  saveChain: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock("@/config/scraper-chain", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/scraper-chain")>();
  return {
    ...actual,
    saveChain: (...args: unknown[]) => chainApi.saveChain(...args),
  };
});

type Records = Record<
  string,
  { ok: boolean; status?: number; detail?: string; at: number }
>;

const stored = vi.hoisted(() => ({
  records: {} as Records,
  saved: [] as Records[],
}));

vi.mock("@/config/scraper-backend", () => ({
  readBackendRecords: () => Promise.resolve({ ...stored.records }),
  saveBackendRecords: (records: Records) => {
    stored.records = { ...records };
    stored.saved.push(records);
    return Promise.resolve();
  },
}));

const probes = vi.hoisted(() => ({ image: vi.fn() }));

vi.mock("@/lib/media-probe", () => ({
  probeImage: (...args: unknown[]) => probes.image(...args),
}));

import { clearHostVerdicts } from "@/stores/scraper-network";

beforeEach(() => {
  setLocale("");
  stored.records = {};
  stored.saved = [];
  api.scraperCheck.mockClear();
  chainApi.saveChain.mockClear();
  settingsApi.read = {};
  settingsApi.write.mockClear();
  clearHostVerdicts();
  probes.image.mockReset();
  // The default answer: the browser can load every host. A test that needs
  // the refused side flips this one call.
  probes.image.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
});

async function mount(openChain = true): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(ScraperChainSection)).container;
    // The rules + stored answers, then the one-time checks and the save.
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  });
  // Most tests are about the table's content; open it the way a reader does.
  if (openChain) {
    const row = container.querySelector(".sdl-scraper-fold-row") as HTMLElement;
    await act(async () => {
      fireEvent.click(row);
    });
  }
  return container;
}

describe("ScraperChainSection", () => {
  it("starts folded and toggles from the whole row", async () => {
    const container = await mount(false);
    const caret = container.querySelector(
      ".sdl-scraper-caret"
    ) as HTMLButtonElement;
    expect(caret.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".sdl-scraper-block")).toBeNull();

    const row = container.querySelector(".sdl-scraper-fold-row") as HTMLElement;
    await act(async () => {
      fireEvent.click(row);
    });
    expect(caret.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".sdl-scraper-block")).not.toBeNull();

    await act(async () => {
      fireEvent.click(row);
    });
    expect(container.querySelector(".sdl-scraper-block")).toBeNull();
  });

  it("toggles once from the caret", async () => {
    const container = await mount(false);
    const caret = container.querySelector(
      ".sdl-scraper-caret"
    ) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(caret);
    });
    // The controls stop the row's handler, so this is one toggle, not two.
    expect(container.querySelector(".sdl-scraper-block")).not.toBeNull();
  });

  it("keeps the test button out of the fold", async () => {
    const container = await mount(false);
    api.scraperCheck.mockClear();
    const test = [...container.querySelectorAll("button.btn")].find((node) =>
      (node.textContent ?? "").includes("Connection test")
    );
    await act(async () => {
      fireEvent.click(test as HTMLElement);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });
    // The checks run and the table stays folded.
    expect(api.scraperCheck).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".sdl-scraper-block")).toBeNull();
  });

  it("checks only the hosts it has no answer for, then saves", async () => {
    const container = await mount();
    const text = container.textContent ?? "";

    expect(text).toContain("R18.dev");
    expect(text).toContain("DATA18");
    // The rule id is internal; the row shows the name alone.
    const firstRow = container.querySelector(".sdl-scraper-row");
    expect(firstRow?.querySelector(".sdl-source-endpoint")).toBeNull();
    expect(firstRow?.querySelector(".sdl-source-name")?.textContent).toBe(
      "R18.dev"
    );
    // The hosts are the check's key, not a column of their own.
    expect(text).not.toContain("pics.dmm.co.jp");
    // The source list's grip, styled for the future drag; one per rule.
    const grips = container.querySelectorAll(".sdl-source-grip");
    expect(grips).toHaveLength(2);
    // The test owns the list: the button comes first, then the column header,
    // whose labels name the aligned columns.
    const markup = container.innerHTML;
    expect(markup.indexOf("Connection test")).toBeLessThan(
      markup.indexOf("sdl-scraper-head")
    );
    expect(text).toContain("Rule");
    expect(text).toContain("Media");
    expect(text).toContain("Route");
    expect(text).toContain("Browser direct");
    expect(text).toContain("Server cache");
    expect(text).toContain("Server check");
    // The one auto shot host was checked on mount; the always media was not.
    expect(probes.image).toHaveBeenCalledTimes(1);
    expect(text).toContain("Reachable");
    expect(text).toContain("Blocked");
    expect(text).toContain("Server cache");
    // The r18 trailer's backend is blocked in the fixture: no route is left.
    expect(text).toContain("Unavailable");
    expect(text).toContain("just now");

    // The first visit asks the backend for every declared host.
    expect(api.scraperCheck).toHaveBeenCalledTimes(1);
    expect(api.scraperCheck.mock.calls[0]?.[0]).toEqual([
      "pics.dmm.co.jp",
      "dmm.co.jp",
      "dt18.com",
    ]);
    const saved = stored.saved[stored.saved.length - 1] ?? {};
    expect(saved["pics.dmm.co.jp"]?.at).toBeGreaterThan(0);
  });

  it("says why a failed server check failed", async () => {
    installOverlayStubs();
    // A stored answer from an earlier visit: the connection never happened,
    // and the probe kept the reason.
    const old = Date.now() - 60_000;
    stored.records = {
      "pics.dmm.co.jp": { ok: true, status: 200, at: old },
      "dmm.co.jp": {
        ok: false,
        status: 0,
        detail: "<urlopen error [Errno -2] Name or service not known>",
        at: old,
      },
      "dt18.com": { ok: true, status: 403, at: old },
    };

    const container = await mount();
    const tips = [...container.querySelectorAll(".stub-tooltip")].map(
      (tip) => tip.textContent
    );
    expect(tips).toContain(
      "<urlopen error [Errno -2] Name or service not known>"
    );

    // The browser's own failure names no cause: an <img> probe only learns
    // that the load failed, and the badge says so instead of guessing.
    clearHostVerdicts();
    probes.image.mockResolvedValue(false);
    const refused = await mount();
    expect(
      [...refused.querySelectorAll(".stub-tooltip")].map(
        (tip) => tip.textContent
      )
    ).toContain("The page could not load a sample image from this host.");
  });

  it("makes no backend request when every host already has an answer", async () => {
    const old = Date.now() - 2 * 3600 * 1000;
    stored.records = {
      "pics.dmm.co.jp": { ok: true, status: 200, at: old },
      "dmm.co.jp": { ok: false, status: 0, at: old },
      "dt18.com": { ok: true, status: 403, at: old },
    };

    const container = await mount();

    expect(api.scraperCheck).not.toHaveBeenCalled();
    expect(stored.saved).toHaveLength(0);
    expect(container.textContent).toContain("2 hours ago");
  });

  it("names no route until the browser check has a sample", async () => {
    // Without a stored still there is nothing to probe, so the browser column
    // says "Not checked"; the route column must not claim "Browser direct"
    // beside it, and an unprobed route is unusable rather than automatic.
    const rule = chain.rules[0]!;
    const sample = rule.shots.sample;
    rule.shots.sample = "";
    try {
      const container = await mount();
      const row = container.querySelector(".sdl-scraper-row");
      const text = row?.textContent ?? "";
      expect(text).toContain("Unavailable");
      expect(text).toContain("Not checked");
      expect(text).not.toContain("Browser direct");
      expect(probes.image).not.toHaveBeenCalled();
    } finally {
      rule.shots.sample = sample;
    }
  });

  it("follows the reader's route in the chain column", async () => {
    // "Cache only" sends every auto gallery through the pool, so the row names
    // the cache even when the browser check succeeded.
    settingsApi.read = { shotsRoute: "cache" };
    const container = await mount();
    const line = container.querySelector(".sdl-scraper-row .sdl-scraper-line");
    const text = line?.textContent ?? "";
    expect(text).toContain("Server cache");
    expect(text).not.toContain("Browser direct");
  });

  it("a forced-direct route with a blocked browser has no route left", async () => {
    settingsApi.read = { shotsRoute: "direct" };
    probes.image.mockResolvedValue(false);
    const container = await mount();
    const line = container.querySelector(".sdl-scraper-row .sdl-scraper-line");
    expect(line?.textContent ?? "").toContain("Unavailable");
  });

  it("turns off a cache-only rule under the direct-only route", async () => {
    // data18's gallery can only be served from the cache; direct-only leaves
    // it no route, so the row says so instead of naming the cache.
    settingsApi.read = { shotsRoute: "direct" };
    const container = await mount();
    const data18 = container
      .querySelectorAll(".sdl-scraper-row")[1]
      ?.querySelector(".sdl-scraper-line");
    const text = data18?.textContent ?? "";
    expect(text).toContain("Off");
    expect(text).not.toContain("Server cache");
  });

  it("saves the media scope", async () => {
    const container = await mount();
    const select = container.querySelector("#sdl-scraper-media-scope");
    expect(select).toBeTruthy();

    await act(async () => {
      fireEvent.change(select as HTMLSelectElement, {
        target: { value: "off" },
      });
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });

    expect(settingsApi.write).toHaveBeenCalledWith("mediaScope", "off");
  });

  it("saves the shot route", async () => {
    const container = await mount();
    const select = container.querySelector("#sdl-scraper-shots-route");
    expect(select).toBeTruthy();

    await act(async () => {
      fireEvent.change(select as HTMLSelectElement, {
        target: { value: "cache" },
      });
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });

    expect(settingsApi.write).toHaveBeenCalledWith("shotsRoute", "cache");
  });

  it("offers the trailer's playback preferences at the end of the card", async () => {
    const container = await mount();
    const autoplay = container.querySelector(
      "#sdl-trailer-autoplay"
    ) as HTMLInputElement;
    const muted = container.querySelector(
      "#sdl-trailer-muted"
    ) as HTMLInputElement;
    // Defaults: a cached trailer starts on its own, and it is muted.
    expect(autoplay.checked).toBe(true);
    expect(muted.checked).toBe(true);

    await act(async () => {
      fireEvent.click(muted);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });
    expect(settingsApi.write).toHaveBeenCalledWith("trailerMuted", false);
  });

  it("probes nothing and disables the test while media is off", async () => {
    settingsApi.read = { mediaScope: "off" };
    const container = await mount();

    expect(api.scraperCheck).not.toHaveBeenCalled();
    expect(probes.image).not.toHaveBeenCalled();
    const button = [...container.querySelectorAll("button.btn")].find((node) =>
      (node.textContent ?? "").includes("Connection test")
    );
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("checks only the enabled side under a partial scope", async () => {
    settingsApi.read = { mediaScope: "trailers" };
    await mount();

    expect(probes.image).not.toHaveBeenCalled();
    expect(api.scraperCheck).toHaveBeenCalledWith(["dmm.co.jp", "dt18.com"]);
  });

  it("saves a disabled rule and dims its row", async () => {
    const container = await mount();
    const input = container.querySelector(
      "#sdl-scraper-r18"
    ) as HTMLInputElement | null;
    expect(input).toBeTruthy();

    await act(async () => {
      fireEvent.click(input as HTMLInputElement);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });

    expect(chainApi.saveChain).toHaveBeenCalledWith({
      order: ["r18", "data18"],
      disabled: ["r18"],
    });
    expect(container.querySelector(".sdl-scraper-row.is-off")).toBeTruthy();
  });

  it("re-tests one badge's side without running the whole chain", async () => {
    const container = await mount();
    api.scraperCheck.mockClear();
    probes.image.mockClear();
    const line = container.querySelector(".sdl-scraper-row .sdl-scraper-line");
    const buttons = line?.querySelectorAll("button.sdl-scraper-test") ?? [];
    expect(buttons).toHaveLength(2);

    await act(async () => {
      fireEvent.click(buttons[0] as HTMLButtonElement);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });
    expect(probes.image).toHaveBeenCalledWith("https://pics.dmm.co.jp/a.jpg");
    expect(api.scraperCheck).not.toHaveBeenCalled();

    const refreshed =
      container.querySelector(".sdl-scraper-row .sdl-scraper-line") ?? line;
    const refreshedButtons =
      refreshed?.querySelectorAll("button.sdl-scraper-test") ?? buttons;
    await act(async () => {
      fireEvent.click(refreshedButtons[1] as HTMLButtonElement);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });
    expect(api.scraperCheck).toHaveBeenCalledWith(["pics.dmm.co.jp"]);
  });

  it("forces both sides from the button", async () => {
    const container = await mount();
    api.scraperCheck.mockClear();
    const button = [...container.querySelectorAll("button.btn")].find((node) =>
      (node.textContent ?? "").includes("Connection test")
    );
    expect(button).toBeTruthy();

    await act(async () => {
      fireEvent.click(button as HTMLElement);
      for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
    });

    expect(probes.image).toHaveBeenCalledTimes(2);
    expect(api.scraperCheck).toHaveBeenCalledTimes(1);
    // The button checks every host of the enabled media.
    expect(api.scraperCheck.mock.calls[0]?.[0]).toEqual([
      "pics.dmm.co.jp",
      "dmm.co.jp",
      "dt18.com",
    ]);
    expect(stored.saved.length).toBeGreaterThan(0);
  });
});
