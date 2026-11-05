// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";
import {
  activateTab,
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

beforeEach(() => {
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/performers/1");
  resetTabInjection();
  // In the real flow onUrlChange sets the id before injection; the tab href is
  // built from it.
  sessionState.performerId = "1";
  sessionState.performerName = "";
  sessionState.entityType = "performer";
  sessionState.loadInitiated = true;
  sessionState.loading = false;
});

describe("injecting the tab", () => {
  it("adds the tab link and pane for a performer", () => {
    performerPage();
    ensureTabInjected();

    const link = document.querySelector(".sdr-nav-link");
    expect(link?.textContent).toBe("Discover");
    expect(link?.getAttribute("href")).toBe("/performers/1/discover");
    expect(document.querySelector(".sdr-tab-pane")).not.toBeNull();
    expect(sessionState.performerId).toBe("1");
    expect(sessionState.entityType).toBe("performer");
  });

  it("does not add a second copy", () => {
    performerPage();
    ensureTabInjected();
    ensureTabInjected();
    expect(document.querySelectorAll(".sdr-tab")).toHaveLength(1);
    expect(document.querySelectorAll(".sdr-tab-pane")).toHaveLength(1);
  });

  it("injects the studio variant", () => {
    studioPage();
    window.history.replaceState({}, "", "/studios/3");
    sessionState.performerId = "3";
    ensureTabInjected();

    expect(document.querySelector(".sdr-nav-link")?.getAttribute("href")).toBe(
      "/studios/3/discover"
    );
    expect(sessionState.entityType).toBe("studio");
    expect(sessionState.performerId).toBe("3");
  });

  it("does nothing off the performer and studio pages", () => {
    document.body.innerHTML = `<div class="nav-tabs"></div>`;
    window.history.replaceState({}, "", "/scenes");
    ensureTabInjected();
    expect(document.querySelector(".sdr-tab")).toBeNull();
  });
});

describe("activating the tab", () => {
  it("mirrors native classes and puts the path back", () => {
    performerPage();
    ensureTabInjected();

    activateTab();

    expect(
      document.querySelector(".sdr-nav-link")?.classList.contains("active")
    ).toBe(true);
    expect(
      document.querySelector(".sdr-tab-pane")?.classList.contains("show")
    ).toBe(true);
    expect(window.location.pathname).toBe("/performers/1/discover");

    deactivateTab();
    expect(window.location.pathname).toBe("/performers/1");
    expect(
      document.querySelector(".sdr-nav-link")?.classList.contains("active")
    ).toBe(false);
    expect(
      document.querySelector(".sdr-tab-pane")?.classList.contains("show")
    ).toBe(false);
  });

  it("opens once per entity when the marker is set", () => {
    performerPage();
    sessionStorage.setItem("SDR:dp:openTab", "1");
    ensureTabInjected();
    expect(sessionStorage.getItem("SDR:dp:openTab")).toBeNull();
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
    expect(document.querySelectorAll(".sdr-tab")).toHaveLength(1);
  });
});

describe("missing DOM", () => {
  it("does nothing without a nav tab list", () => {
    document.body.innerHTML = `<div class="performer-page"></div>`;
    ensureTabInjected();
    expect(document.querySelector(".sdr-tab")).toBeNull();
  });

  it("activation and deactivation are no-ops without the tab", () => {
    activateTab();
    deactivateTab();
    expect(document.querySelector(".sdr-tab")).toBeNull();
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
    const pane = document.querySelector(".sdr-tab-pane") as HTMLElement;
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
    expect(document.querySelector(".sdr-nav-link")).not.toBeNull();
  });
});
