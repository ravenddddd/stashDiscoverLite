// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { pageState } from "@/discover/state";
import {
  closePerfModal,
  openPerfModal,
  renderPerfFilter,
  renderStudioFilter,
} from "@/discover/views/perf-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
let ignored = false;

function performerGroup() {
  return {
    performer: { stashId: "p1", name: "A", image: "a.jpg", localId: "7" },
    newest: "2026-01-02",
    items: [
      {
        endpoint: "https://javstash.org/graphql",
        scene: { id: "s1", release_date: "2026-01-01", title: "S1" },
      },
    ],
  };
}

const latest = {
  source: { endpoint: "https://javstash.org/graphql", apiKey: "k" },
};

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  ignored = false;
  document.body.innerHTML = "";
  pageState.d = { latest };
  pageState.err = {};
  pageState.perfGroup = null;
  pageState.perfFrom = null;
  pageState.studioGroup = null;
  pageState.search = "";
  setPageActions({
    render,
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
    isPerformerIgnored: () => ignored,
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL,
  });
  (window as unknown as { SDR?: unknown }).SDR = {
    buildSceneCard: () => {
      const card = document.createElement("div");
      card.className = "scene-card";
      const section = document.createElement("div");
      section.className = "thumbnail-section";
      card.appendChild(section);
      return card;
    },
    buildSceneTable: () => document.createElement("div"),
    localDateStr: () => "2026-11-07",
    cacheImage: (img: HTMLImageElement, url: string) => {
      img.src = url;
    },
    bindOverlayClose: () => undefined,
    guardScrollChain: () => undefined,
    modalBack: { hold: () => 1, release: () => undefined },
    boxPerfDetail: () => Promise.resolve({ gender: "FEMALE" }),
    callBoxSceneList: () =>
      Promise.resolve({ scenes: [{ id: "s9", release_date: "2026-01-01" }] }),
    brandNameForEndpoint: () => "JavStash",
    boxWebBase: () => "https://javstash.org",
    layoutCardGrid: () => undefined,
    banButton: () => document.createElement("button"),
    dpIgnore: {
      ignorePerformer: () => ({ ok: true, key: "k" }),
      remove: () => ({ ok: true }),
    },
    toast: () => undefined,
  };
  callGQL.mockResolvedValue({ findPerformer: { gender: "FEMALE" } });
});

describe("renderPerfFilter", () => {
  it("asks to be opened from a card when there is no group", () => {
    const content = document.createElement("div");
    renderPerfFilter(content);
    expect(content.textContent).toContain("Open from a performer card");
  });

  it("renders the head, the actions and the scenes", () => {
    pageState.perfGroup = performerGroup();
    pageState.perfFrom = "follow";
    const content = document.createElement("div");
    renderPerfFilter(content);
    expect(content.querySelector(".sdr-dp-pfhead.has-back")).not.toBeNull();
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(content.textContent).toContain("1 new · newest 2026-01-02");
    expect(content.textContent).toContain("Follow");
    expect(content.textContent).toContain("Discover tab");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);

    (content.querySelector(".sdr-dp-extbtn") as HTMLElement).click();
    expect(switchView).toHaveBeenCalledWith("follow");
  });

  it("offers a restore when the performer is ignored", () => {
    ignored = true;
    pageState.perfGroup = performerGroup();
    const content = document.createElement("div");
    renderPerfFilter(content);
    expect(content.textContent).toContain("This performer is ignored");
    expect(content.querySelector(".sdr-dp-ignbox .sdr-dp-btn")).not.toBeNull();
  });
});

describe("renderStudioFilter", () => {
  it("asks to be opened from a studio card when there is no group", () => {
    const content = document.createElement("div");
    renderStudioFilter(content);
    expect(content.textContent).toContain("Open from a studio card");
  });

  it("renders the studio head and its scenes", () => {
    pageState.d = {
      latest,
      studios: { source: { endpoint: "https://javstash.org/graphql" } },
    };
    pageState.studioGroup = {
      studio: { name: "DAHLIA", stashId: "st1", localId: "3" },
      newest: "2026-01-02",
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    };
    const content = document.createElement("div");
    renderStudioFilter(content);
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("DAHLIA");
    expect(content.textContent).toContain("favorited");
    expect(content.textContent).toContain("Studio page");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
  });
});

describe("openPerfModal", () => {
  it("shows the head and the related scenes, and closes", async () => {
    await openPerfModal({
      src: "co",
      stashId: "p1",
      name: "A",
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    });
    const overlay = document.querySelector(".sdr-dp-modal-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(overlay?.textContent).toContain("Related scenes");
    expect(overlay?.querySelectorAll(".scene-card")).toHaveLength(1);

    (overlay?.querySelector(".sdr-dp-modal-close") as HTMLElement).click();
    closePerfModal();
    expect(document.querySelector(".sdr-dp-modal-overlay")).toBeNull();
  });
});
