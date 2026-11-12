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

const chain = vi.hoisted(() => ({
  rules: [
    {
      id: "r18",
      name: "r18.dev",
      order: 10,
      shots: {
        cache: "auto",
        hosts: ["pics.dmm.co.jp"],
        sample: "https://pics.dmm.co.jp/a.jpg",
      },
      trailer: {
        cache: "auto",
        hosts: ["dmm.co.jp", "dmm.com"],
        sample: "https://cc3001.dmm.co.jp/p.mp4",
      },
    },
    {
      id: "data18",
      name: "data18.com",
      order: 20,
      shots: { cache: "always", hosts: ["dt18.com"], sample: "" },
      trailer: { cache: "always", hosts: ["dt18.com"], sample: "" },
    },
  ],
}));

vi.mock("@/api/scrapers", () => ({
  scraperRules: () => Promise.resolve(chain.rules),
}));

const net = vi.hoisted(() => {
  const store: Record<string, { ok: boolean; at: number }> = {};
  return {
    store,
    testHost: vi.fn(async (host: string) => {
      const verdict = { ok: true, at: Date.now() };
      store[host] = verdict;
      return verdict;
    }),
    freshHostVerdicts: () => ({ ...store }),
    hostVerdict: (host: string) => store[host],
    hostOf: (url: string) => new URL(url).hostname.toLowerCase(),
  };
});

vi.mock("@/lib/scraper-network", () => net);

beforeEach(() => {
  setLocale("");
  for (const key of Object.keys(net.store)) delete net.store[key];
  net.testHost.mockClear();
});

afterEach(() => {
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(ScraperChainSection)).container;
    // The rules read, then the one-time check.
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

describe("ScraperChainSection", () => {
  it("lists the rules in order with their media and hosts", async () => {
    const container = await mount();
    const text = container.textContent ?? "";

    expect(text).toContain("1. r18.dev");
    expect(text).toContain("2. data18.com");
    expect(text).toContain("pics.dmm.co.jp");
    expect(text).toContain("dt18.com");
    // The auto hosts were checked once on mount; the always media was not.
    expect(net.testHost).toHaveBeenCalledTimes(2);
    expect(text).toContain("Reachable");
    expect(text).toContain("Server cache");
  });

  it("rechecks every auto host from the button", async () => {
    const container = await mount();
    const button = [...container.querySelectorAll("button")].find((node) =>
      (node.textContent ?? "").includes("Connection test")
    );
    expect(button).toBeTruthy();

    await act(async () => {
      fireEvent.click(button as HTMLElement);
      for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
    });

    expect(net.testHost).toHaveBeenCalledTimes(4);
  });
});
