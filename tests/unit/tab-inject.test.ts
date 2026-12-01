// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";
import { getTabView, publishTabView } from "@/features/tab/state/tab-view";
import {
  activateTab,
  captureTabIntent,
  deactivateTab,
  ensureTabInjected,
  resetTabInjection,
} from "@/features/tab/ui/inject";

vi.mock("@/stores/server-store", () => ({
  whenStoreReady: () => Promise.resolve(),
  storeBridge: {},
}));

function performerPage(): void {
  document.body.innerHTML = `
    <div class="performer-tabs">
      <ul class="nav-tabs">
        <li class="nav-item"><a class="nav-link active" href="/performers/1/scenes">Scenes</a></li>
      </ul>
      <div class="tab-content"><div class="tab-pane active show"></div></div>
    </div>`;
}

function studioPage(): void {
  document.body.innerHTML = `
    <div class="studio-tabs">
      <ul class="nav-tabs"></ul>
      <div class="tab-content"></div>
    </div>`;
}

function tagPage(): void {
  document.body.innerHTML = `
    <div class="tag-tabs">
      <ul class="nav-tabs"></ul>
      <div class="tab-content"></div>
    </div>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/performers/1");
  resetTabInjection();
  // In the real flow onUrlChange sets the id before injection; the tab href is
  // built from it.
  sessionState.performerId = "1";
  sessionState.entityType = "performer";
  sessionState.loadInitiated = true;
});

describe("injecting the tab", () => {
  it("adds the tab link and pane for a performer", () => {
    performerPage();
    ensureTabInjected();

    const link = document.querySelector(".sdl-nav-link");
    expect(link?.textContent).toBe("Discover");
    expect(link?.getAttribute("href")).toBe("/performers/1?tab=discover");
    expect(document.querySelector(".sdl-tab-pane")).not.toBeNull();
    expect(sessionState.performerId).toBe("1");
    expect(sessionState.entityType).toBe("performer");
  });

  it("carries the count beside its label, as Stash's own tabs do", () => {
    performerPage();
    ensureTabInjected();

    const badge = document.querySelector(
      ".sdl-nav-link .badge"
    ) as HTMLElement | null;
    expect(badge).not.toBeNull();
    // Stash's `TabTitleCounter` shows no badge at zero.
    expect(badge?.style.display).toBe("none");

    publishTabView({ footer: { ...getTabView().footer, total: 12 } });
    expect(badge?.textContent).toBe("12");
    expect(badge?.getAttribute("data-value")).toBe("12");
    expect(badge?.style.display).toBe("");
  });

  it("drops the old count when navigation resets the tab", () => {
    performerPage();
    ensureTabInjected();
    publishTabView({ footer: { ...getTabView().footer, total: 12 } });
    const badge = document.querySelector(".sdl-nav-link .badge") as HTMLElement;
    expect(badge.textContent).toBe("12");

    // Leaving the entity takes its number with it: the next page shows its
    // own only once the read answers.
    resetTabInjection();
    expect(badge.textContent).toBe("");
    expect(badge.hasAttribute("data-value")).toBe(false);
    expect(badge.style.display).toBe("none");
  });

  it("drops every page-layer value with the entity", () => {
    // These switches describe the list on screen, and the address carries
    // them; entity B must not inherit entity A's filters.
    sessionState.pageIncludeUpcoming = true;
    sessionState.pageEndpoint = "https://b.test/graphql";
    sessionState.pageSceneState = "wanted";
    sessionState.pageCacheOnly = true;
    sessionState.releasedOnly = false;
    sessionState.cacheOnly = true;

    resetTabInjection();

    expect(sessionState.pageIncludeUpcoming).toBeNull();
    expect(sessionState.pageEndpoint).toBeNull();
    expect(sessionState.pageSceneState).toBeNull();
    expect(sessionState.pageCacheOnly).toBeNull();
    expect(sessionState.releasedOnly).toBe(true);
    expect(sessionState.cacheOnly).toBe(false);
  });

  it("does not add a second copy", () => {
    performerPage();
    ensureTabInjected();
    ensureTabInjected();
    expect(document.querySelectorAll(".sdl-tab")).toHaveLength(1);
    expect(document.querySelectorAll(".sdl-tab-pane")).toHaveLength(1);
  });

  it("re-injects when the same id is another entity type", () => {
    // The old tab is still in the DOM; only the route changed. Its id alone
    // matches, so the guard has to compare the entity type too.
    performerPage();
    ensureTabInjected();

    window.history.replaceState({}, "", "/studios/1");
    ensureTabInjected();

    expect(document.querySelector(".sdl-nav-link")?.getAttribute("href")).toBe(
      "/studios/1?tab=discover"
    );
    expect(sessionState.entityType).toBe("studio");
  });

  it("injects the studio variant", () => {
    studioPage();
    window.history.replaceState({}, "", "/studios/3");
    sessionState.performerId = "3";
    ensureTabInjected();

    expect(document.querySelector(".sdl-nav-link")?.getAttribute("href")).toBe(
      "/studios/3?tab=discover"
    );
    expect(sessionState.entityType).toBe("studio");
    expect(sessionState.performerId).toBe("3");
  });

  it("injects the tag variant", () => {
    tagPage();
    window.history.replaceState({}, "", "/tags/45");
    sessionState.performerId = "45";
    ensureTabInjected();

    expect(document.querySelector(".sdl-nav-link")?.getAttribute("href")).toBe(
      "/tags/45?tab=discover"
    );
    expect(sessionState.entityType).toBe("tag");
    expect(sessionState.performerId).toBe("45");
  });

  it("does nothing off the performer and studio pages", () => {
    document.body.innerHTML = `<div class="nav-tabs"></div>`;
    window.history.replaceState({}, "", "/scenes");
    ensureTabInjected();
    expect(document.querySelector(".sdl-tab")).toBeNull();
  });
});

describe("activating the tab", () => {
  it("mirrors native classes and marks the address", () => {
    performerPage();
    ensureTabInjected();

    activateTab();

    expect(
      document.querySelector(".sdl-nav-link")?.classList.contains("active")
    ).toBe(true);
    expect(
      document.querySelector(".sdl-tab-pane")?.classList.contains("show")
    ).toBe(true);
    expect(window.location.pathname).toBe("/performers/1");
    expect(window.location.search).toBe("?tab=discover");

    deactivateTab();
    expect(window.location.search).toBe("");
    expect(
      document.querySelector(".sdl-nav-link")?.classList.contains("active")
    ).toBe(false);
    expect(
      document.querySelector(".sdl-tab-pane")?.classList.contains("show")
    ).toBe(false);
  });

  it("leaves the cache-only page layer and its address param behind", () => {
    performerPage();
    ensureTabInjected();
    sessionState.pageCacheOnly = true;
    sessionState.cacheOnly = true;
    window.history.replaceState({}, "", "/performers/1?tab=discover&cached=1");

    deactivateTab();

    expect(sessionState.pageCacheOnly).toBeNull();
    expect(sessionState.cacheOnly).toBe(false);
    expect(window.location.search).not.toContain("cached");
  });
});

describe("resetting", () => {
  it("forgets the injected entity so the next page injects again", () => {
    performerPage();
    ensureTabInjected();
    resetTabInjection();
    document.body.innerHTML = "";
    performerPage();

    ensureTabInjected();
    expect(document.querySelectorAll(".sdl-tab")).toHaveLength(1);
  });
});

describe("missing DOM", () => {
  it("does nothing without a nav tab list", () => {
    document.body.innerHTML = `<div class="performer-page"></div>`;
    ensureTabInjected();
    expect(document.querySelector(".sdl-tab")).toBeNull();
  });

  it("activation and deactivation are no-ops without the tab", () => {
    activateTab();
    deactivateTab();
    expect(document.querySelector(".sdl-tab")).toBeNull();
  });
});

describe("sort dropdown dismissal", () => {
  it("closes an open sort dropdown on Escape and outside clicks", () => {
    performerPage();
    ensureTabInjected();
    const group = document.createElement("div");
    group.className = "sort-by-select show";
    const menu = document.createElement("div");
    menu.className = "dropdown-menu show";
    const toggle = document.createElement("button");
    toggle.className = "dropdown-toggle";
    toggle.setAttribute("aria-expanded", "true");
    group.append(menu, toggle);
    const pane = document.querySelector(".sdl-tab-pane") as HTMLElement;
    pane.appendChild(group);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(group.classList.contains("show")).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    group.classList.add("show");
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(group.classList.contains("show")).toBe(false);
  });
});

describe("nav fallbacks", () => {
  it("finds a bare .nav-tabs container", () => {
    document.body.innerHTML = `<div class="main-content"><ul class="nav-tabs"></ul><div class="tab-content"></div></div>`;
    window.history.replaceState({}, "", "/performers/1");
    ensureTabInjected();
    expect(document.querySelector(".sdl-nav-link")).not.toBeNull();
  });
});

describe("deep link", () => {
  it("opens the tab when the address carries ?tab=discover", () => {
    performerPage();
    window.history.replaceState({}, "", "/performers/1?tab=discover");
    ensureTabInjected();

    expect(
      document.querySelector(".sdl-nav-link")?.classList.contains("active")
    ).toBe(true);
    expect(
      document.querySelector(".sdl-tab-pane")?.classList.contains("show")
    ).toBe(true);
    expect(window.location.search).toBe("?tab=discover");
  });

  it("keeps a native tab's path when the marker is removed", () => {
    performerPage();
    ensureTabInjected();
    // The native router moved to its own tab while the marker was set.
    window.history.replaceState({}, "", "/performers/1/scenes?tab=discover");
    deactivateTab();

    expect(window.location.pathname).toBe("/performers/1/scenes");
    expect(window.location.search).toBe("");
  });
});

describe("deep-link intent", () => {
  it("reads the marker from the navigation URL, page included", () => {
    expect(captureTabIntent("http://stash/performers/2?tab=discover")).toEqual({
      kind: "performer",
      id: "2",
      page: null,
      upcoming: null,
      endpoint: null,
      sceneState: null,
      criteria: [],
    });
    expect(
      captureTabIntent("http://stash/performers/2?tab=discover&p=5")
    ).toEqual({
      kind: "performer",
      id: "2",
      page: 5,
      upcoming: null,
      endpoint: null,
      sceneState: null,
      criteria: [],
    });
    expect(captureTabIntent("http://stash/studios/3?tab=discover")).toEqual({
      kind: "studio",
      id: "3",
      page: null,
      upcoming: null,
      endpoint: null,
      sceneState: null,
      criteria: [],
    });
    // The released filter's page layer survives Stash's redirect with the
    // rest of the query, so the intent has to carry it too.
    expect(
      captureTabIntent("http://stash/performers/2?tab=discover&upcoming=1")
    ).toEqual({
      kind: "performer",
      id: "2",
      page: null,
      upcoming: true,
      endpoint: null,
      sceneState: null,
      criteria: [],
    });
    // The source's page layer rides in the intent too.
    expect(
      captureTabIntent(
        "http://stash/performers/2?tab=discover&endpoint=https%3A%2F%2Fbox.test%2Fgraphql"
      )
    ).toEqual({
      kind: "performer",
      id: "2",
      page: null,
      upcoming: null,
      endpoint: "https://box.test/graphql",
      sceneState: null,
      criteria: [],
    });
    // The scene filter's page layer rides in the intent too.
    expect(
      captureTabIntent("http://stash/performers/2?tab=discover&state=wanted")
    ).toEqual({
      kind: "performer",
      id: "2",
      page: null,
      upcoming: null,
      endpoint: null,
      sceneState: "wanted",
      criteria: [],
    });
    // The filter's criteria ride in the intent too: Stash's redirect drops
    // the query, and without them a shared filtered link opens unfiltered.
    const criterion = JSON.stringify({
      type: "tags",
      modifier: "INCLUDES_ALL",
      value: { items: [{ id: "tag-1", label: "Tag" }], excluded: [] },
    });
    expect(
      captureTabIntent(
        "http://stash/performers/2?tab=discover&c=" +
          encodeURIComponent(criterion)
      )
    ).toEqual({
      kind: "performer",
      id: "2",
      page: null,
      upcoming: null,
      endpoint: null,
      sceneState: null,
      criteria: [criterion],
    });
    expect(captureTabIntent("http://stash/performers/2?tab=scenes")).toBeNull();
    expect(captureTabIntent("not a url")).toBeNull();
  });
});
