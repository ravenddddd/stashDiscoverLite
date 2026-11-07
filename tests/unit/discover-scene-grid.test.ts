// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { pageState } from "@/discover/state";
import { setPageActions } from "@/discover/context";
import { cardCtx, decorateCard, sceneGrid } from "@/discover/render/scene-grid";

const render = vi.fn();

function item(id: string, overrides: Record<string, unknown> = {}) {
  return {
    endpoint: "https://javstash.org/graphql",
    scene: {
      id,
      title: `T ${id}`,
      code: id.toUpperCase(),
      release_date: "2020-01-01",
      images: [{ url: "a.jpg" }],
      ...overrides,
    },
    images: [{ url: "a.jpg" }],
  };
}

/** A stand-in for the main bundle's DOM card builder. */
function buildSceneCard(): HTMLElement {
  const card = document.createElement("div");
  card.className = "scene-card";
  const section = document.createElement("div");
  section.className = "thumbnail-section";
  card.appendChild(section);
  return card;
}

function buildSceneTable(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML =
    "<table><tbody><tr><td class='cover_image-data'><a>x</a></td></tr></tbody></table>";
  return wrap;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setLocale("");
  pageState.view = "overview";
  pageState.mode = "grid";
  pageState.d = {};
  setPageActions({
    render,
    paintFollowCounts: vi.fn(),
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
  (window as unknown as { SDR?: unknown }).SDR = {
    buildSceneCard,
    buildSceneTable,
    localDateStr: () => "2026-11-07",
  };
});

describe("decorateCard", () => {
  it("shows the countdown instead of the preview pill", () => {
    const card = decorateCard(
      buildSceneCard(),
      item("a", { release_date: "2026-11-10" }),
      {
        days: true,
      }
    );
    expect(card.querySelector(".sdr-overlay-days")?.textContent).toBe("in 3d");
  });

  it("marks a scene that features a library performer", () => {
    const entry = item("a") as ReturnType<typeof item> & {
      hasLocalPerformer?: boolean;
    };
    entry.hasLocalPerformer = true;
    const card = decorateCard(buildSceneCard(), entry, { inlib: true });
    const badge = card.querySelector(".sdr-overlay-inlib");
    expect(badge?.textContent).toBe("Known");
    expect((badge as HTMLElement).title).toBe(
      "Features a performer in your library"
    );
  });

  it("adds the unread border and clears it on click", () => {
    const card = decorateCard(buildSceneCard(), item("a"), { unread: true });
    expect(card.classList.contains("sdr-card-new")).toBe(true);
    card.click();
    expect(card.classList.contains("sdr-card-new")).toBe(false);
    // The overview only comes off; the follow view rebuilds its headers.
    expect(render).not.toHaveBeenCalled();
  });

  it("rebuilds the follow view, whose group header shows the count", () => {
    pageState.view = "follow";
    const card = decorateCard(buildSceneCard(), item("a"), { unread: true });
    card.click();
    expect(render).toHaveBeenCalledTimes(1);
  });
});

describe("sceneGrid", () => {
  it("builds a grid of decorated cards in grid mode", () => {
    const grid = sceneGrid([item("a"), item("b")]);
    expect(grid.className).toBe("sdr-card-grid");
    expect(grid.children).toHaveLength(2);
    expect(
      (grid.children[0] as HTMLElement & { __sdrItem?: unknown }).__sdrItem
    ).toBeDefined();
  });

  it("builds the table only when the view allows list mode", () => {
    pageState.mode = "list";
    const table = sceneGrid([item("a")], { allowList: true });
    expect(table.querySelector("table")).not.toBeNull();
    const notAllowed = sceneGrid([item("a")]);
    expect(notAllowed.className).toBe("sdr-card-grid");
  });
});

describe("cardCtx", () => {
  it("maps the library performers by lowercased source", () => {
    pageState.d = {
      latest: {
        source: { endpoint: "https://JavStash.org/graphql" },
        linked: [
          {
            stashId: "P-1",
            localId: "1",
            name: "A",
            image: null,
          },
        ],
      },
    };
    const ctx = cardCtx();
    expect(ctx.queryBoxes).toEqual([]);
    expect(
      ctx.localPerformerMaps["https://javstash.org/graphql"]
    ).toMatchObject({
      "p-1": { id: "1", name: "A" },
    });
  });
});
