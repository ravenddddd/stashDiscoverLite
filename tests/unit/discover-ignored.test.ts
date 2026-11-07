// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/discover/context";
import { dpPrefs, LS_PREFIX, pageState } from "@/discover/state";
import { IgnoredView } from "@/discover/views/ignored";

const performerRow = {
  at: 1_700_000_000_000,
  name: "A",
  country: "",
  birthdate: "",
  gender: "",
  alias_list: [],
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pageState.page = 1;
  // The performer subtitle falls back to the source name when the snapshot has
  // no flag, age or alias; that is the path that once called a helper left
  // behind in the old page body.
  (window as unknown as { SDR?: unknown }).SDR = {
    dpIgnore: {
      count: () => ({ scenes: 0, performers: 1 }),
      trimmed: () => 0,
      scenes: () => ({}),
      performers: () => ({ "https://stashdb.org/graphql:p1": performerRow }),
      backfillPerformers: vi.fn(),
      remove: () => ({ ok: true }),
      exportJSON: () => "{}",
      importJSON: () => ({ ok: true }),
      restoreAll: () => ({ ok: true }),
    },
  };
  setPageActions({
    render: vi.fn(),
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerfModal: vi.fn(),
    ignoredPerformers: () => ({}),
    pollFollows: vi.fn(),
    layoutCards: vi.fn(),
    applyBadgePrefs: vi.fn(),
    isPerformerIgnored: () => false,
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  installReactDom();
});

afterEach(() => {
  cleanup();
});

function render(): HTMLElement {
  return renderTree(React.createElement(IgnoredView)).container;
}

describe("renderIgnored", () => {
  it("counts both kinds and shows the performers the source of a bare record", () => {
    let content = render();
    expect(content.textContent).toContain("Scenes · 0");
    expect(content.textContent).toContain("Performers · 1");

    const tab = [...content.querySelectorAll(".sdr-dp-igntabs .sdr-dp-tab")][1];
    (tab as HTMLButtonElement).click();
    content = render();

    const card = content.querySelector(".sdr-dp-igperf");
    expect(card?.textContent).toContain("A");
    // No alias, no flag, no age: the fallback names the box.
    expect(card?.textContent).toContain("StashDB");
  });

  it("writes the page size into the preferences", () => {
    const content = render();
    const select = content.querySelector(".sdr-dp-ignpp") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "48" } });
    expect(dpPrefs().perPage).toBe(48);
    expect(localStorage.getItem(`${LS_PREFIX}prefs`)).toContain("48");
  });
});
