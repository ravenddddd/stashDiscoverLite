// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { pageState } from "@/discover/state";
import { FOLLOW_KEY, readIs } from "@/discover/stores";
import { renderFollow } from "@/discover/views/follow";

const switchView = vi.fn();

const latest = {
  source: { endpoint: "https://javstash.org/graphql" },
  linked: [],
  actorsWithNew: [
    {
      performer: { stashId: "p1", name: "A" },
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    },
    {
      performer: { stashId: "p2", name: "B" },
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s2", release_date: "2026-01-02" },
        },
      ],
    },
  ],
};

function follow(stashId: string, name: string) {
  return {
    stashId,
    endpoint: "https://javstash.org/graphql",
    name,
    image: null,
    localId: null,
    addedAt: 0,
  };
}

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.search = "";
  pageState.followOpenKey = null;
  setPageActions({
    render: vi.fn(),
    paintFollowCounts: vi.fn(),
    refresh: vi.fn(),
    switchView,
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
  (window as unknown as { SDR?: unknown }).SDR = {
    buildSceneCard: () => document.createElement("div"),
    buildSceneTable: () => document.createElement("div"),
    localDateStr: () => "2026-11-07",
    cacheImage: () => undefined,
  };
});

describe("renderFollow", () => {
  it("shows the loading panel without a dataset", () => {
    const content = document.createElement("div");
    renderFollow(content);
    expect(content.querySelector(".sdr-dp-loading-dots")).not.toBeNull();
  });

  it("says what to do when nothing is followed", () => {
    pageState.d = { latest };
    const content = document.createElement("div");
    renderFollow(content);
    expect(content.textContent).toContain("Not following anyone yet");
    // The empty state carries the import button.
    expect(content.querySelector(".sdr-dp-btn.ghost")).not.toBeNull();
  });

  it("pulls an ignored follow into its own bar instead of hiding it", () => {
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({ performers: { p1: follow("p1", "A") } })
    );
    pageState.d = { latest };
    setPageActions({
      ...({
        render: vi.fn(),
        paintFollowCounts: vi.fn(),
        refresh: vi.fn(),
        switchView,
        ensureData: vi.fn(),
        ensureViewData: vi.fn(),
        openPerfFilter: vi.fn(),
        openPerfModal: vi.fn(),
        pollFollows: vi.fn(),
        layoutCards: vi.fn(),
        applyBadgePrefs: vi.fn(),
        isPerformerIgnored: () => false,
        restoreIgnore: () => true,
        toast: vi.fn(),
        callGQL: vi.fn(),
      } as const),
      ignoredPerformers: () => ({ "https://javstash.org/graphql:p1": true }),
    });

    const content = document.createElement("div");
    renderFollow(content);
    expect(content.querySelector(".sdr-dp-ignbar")?.textContent).toContain(
      "1 followed performer ignored"
    );
    (
      content.querySelector(".sdr-dp-ignbar .sdr-dp-btn") as HTMLButtonElement
    ).click();
    expect(switchView).toHaveBeenCalledWith("ignored");
  });

  it("lists the follows with their counts, unread first", () => {
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({
        performers: { p1: follow("p1", "A"), p2: follow("p2", "B") },
      })
    );
    pageState.d = { latest };
    const content = document.createElement("div");
    renderFollow(content);
    const rows = content.querySelectorAll(".sdr-dp-fgrp");
    expect(rows).toHaveLength(2);
    expect(content.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "2 followed · 2 unread"
    );
    expect(rows[0]?.textContent).toContain("1 new · 1 unread");
  });

  it("filters by the search box", () => {
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({
        performers: { p1: follow("p1", "A"), p2: follow("p2", "B") },
      })
    );
    pageState.d = { latest };
    pageState.search = "b";
    const content = document.createElement("div");
    renderFollow(content);
    expect(content.querySelectorAll(".sdr-dp-fgrp")).toHaveLength(1);
    expect(content.textContent).toContain("B");
  });

  it("marks everything read", () => {
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({ performers: { p1: follow("p1", "A") } })
    );
    pageState.d = { latest };
    const content = document.createElement("div");
    renderFollow(content);
    const markAll = [...content.querySelectorAll(".sdr-dp-btn.primary")][0] as
      | HTMLButtonElement
      | undefined;
    markAll?.click();
    expect(readIs("https://javstash.org/graphql", "s1")).toBe(true);
  });

  it("opens a row and remembers it", () => {
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({ performers: { p1: follow("p1", "A") } })
    );
    pageState.d = { latest };
    const content = document.createElement("div");
    renderFollow(content);
    (content.querySelector(".sdr-dp-fgrp-head") as HTMLElement).click();
    expect(pageState.followOpenKey).toBe("p1");
  });
});
