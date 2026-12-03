// @vitest-environment jsdom
/**
 * The tab's answer to the scene dialog's page edges.
 *
 * The dialog asks the list that registered the card's grid to turn a page;
 * for the injected tab that answer is this module. The turn reads the page
 * through the controller, which is mocked here so the rules can be checked
 * without a source.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const goToPage = vi.fn();
vi.mock("@/features/tab/controller", () => ({
  goToPage: (...args: unknown[]) => goToPage(...args),
}));

import { sessionState } from "@/features/tab/state/session";
import { tabListTurn } from "@/features/tab/ui/list-turn";

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sessionState, {
    tabActive: true,
    tabStoredWhole: true,
    // Three pages of forty; the reach is the count the read answered.
    filteredCount: 120,
    cachedMissing: Array.from({ length: 120 }, (_, index) => ({
      key: `k${index}`,
    })),
    currentPage: 2,
    perPage: 40,
    loadError: "",
  });
});

describe("the tab's list turn", () => {
  it("knows its neighbouring pages", () => {
    const turn = tabListTurn();
    expect(turn.canTurn(1)).toBe(true);
    expect(turn.canTurn(3)).toBe(true);
    expect(turn.canTurn(0)).toBe(false);
    expect(turn.canTurn(4)).toBe(false);
  });

  it("answers nothing while the tab is not the pane on screen", () => {
    sessionState.tabActive = false;
    expect(tabListTurn().canTurn(3)).toBe(false);
  });

  it("reads the page it is asked for", async () => {
    goToPage.mockImplementation(async (page: number) => {
      sessionState.currentPage = page;
    });

    await expect(tabListTurn().turnTo(3)).resolves.toBeUndefined();
    expect(goToPage).toHaveBeenCalledWith(3);
  });

  it("fails when the read did not land", async () => {
    // A failed read leaves the old page's cards on screen; the dialog must
    // not open one of them as if the turn had worked.
    goToPage.mockResolvedValue(undefined);

    await expect(tabListTurn().turnTo(3)).rejects.toThrow();
  });

  it("owns only the cards inside the pane", () => {
    const pane = document.createElement("div");
    pane.className = "sdl-tab-pane";
    const card = document.createElement("div");
    card.className = "sdl-scene-card";
    pane.appendChild(card);
    const outside = document.createElement("div");
    outside.className = "sdl-scene-card";

    const turn = tabListTurn();
    expect(turn.owns?.(card)).toBe(true);
    expect(turn.owns?.(outside)).toBe(false);
    expect(turn.owns?.(null)).toBe(false);
  });
});
