// @vitest-environment jsdom
/**
 * The list shell the tab, the scene-feed views and the entity lists draw in.
 *
 * Three surfaces hand it the same four pieces (index, pager, loading swap,
 * the dialog's page turn), so the rules are pinned here once rather than
 * through each caller.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import type { ListPager } from "@/ui/scene-list/pager";
import { SceneListView, SceneGrid } from "@/ui/scene-list/view";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

function cards(ids: string[]): unknown {
  return React.createElement(
    "div",
    { className: "sdl-scene-grid" },
    ids.map((id) =>
      React.createElement("div", { key: id, className: "sdl-scene-card" }, id)
    )
  );
}

describe("the list shell", () => {
  it("draws the result index, and hides it while a read runs", () => {
    const view = render(
      React.createElement(
        SceneListView,
        {
          page: 1,
          perPage: 40,
          total: 3,
          onPage: vi.fn(),
        },
        cards(["a"])
      )
    );
    expect(view.container.querySelector(".paginationIndex")?.textContent).toBe(
      "1-3 of 3"
    );

    view.rerender(
      React.createElement(
        SceneListView,
        {
          page: 1,
          perPage: 40,
          total: 3,
          loading: true,
          onPage: vi.fn(),
        },
        cards(["a"])
      )
    );
    expect(view.container.querySelector(".paginationIndex")).toBeNull();
    expect(view.container.querySelector(".LoadingIndicator")).not.toBeNull();
    // The old page's rows are not left under the spinner.
    expect(view.container.querySelector(".sdl-scene-grid")).toBeNull();
  });

  it("carries an approximate total to the index", () => {
    const view = render(
      React.createElement(
        SceneListView,
        {
          page: 1,
          perPage: 40,
          total: 3,
          totalIsApproximate: true,
          approximateTitle: "approx",
          onPage: vi.fn(),
        },
        cards(["a"])
      )
    );
    const index = view.container.querySelector(".paginationIndex");
    expect(index?.textContent?.replace(/ /g, " ")).toBe("1-3 of ~3");
    expect(index?.querySelector("[title]")?.getAttribute("title")).toBe(
      "approx"
    );
  });

  it("offers the pager only when the list has another page", () => {
    const single = render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 40,
        total: 40,
        onPage: vi.fn(),
      })
    );
    expect(single.container.querySelector(".sdl-tab-footer")).toBeNull();

    const paged = render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 40,
        total: 41,
        onPage: vi.fn(),
      })
    );
    expect(paged.container.querySelector(".sdl-tab-footer")).not.toBeNull();
  });

  it("registers the list for the dialog's page edges", async () => {
    let pager: ListPager | null = null;
    const turnTo = vi.fn();
    const items = ["a", "b", "c"];
    const view = render(
      React.createElement(
        SceneListView,
        {
          page: 2,
          perPage: 1,
          total: 3,
          items,
          onPage: vi.fn(),
          registerPager: (registered: ListPager) => {
            pager = registered;
            return () => {
              pager = null;
            };
          },
          turn: {
            canTurn: (page: number) => page >= 1 && page <= 3,
            turnTo,
          },
        },
        React.createElement(
          SceneGrid,
          {},
          [1, 2, 3].map((n) =>
            React.createElement(
              "div",
              { key: n, className: "sdl-scene-card" },
              String(n)
            )
          )
        )
      )
    );

    expect(pager).not.toBeNull();
    const registered = pager as unknown as ListPager;
    // Page 2 of 3: both edges exist, and the turn names the page.
    expect(registered.canTurn?.(1)).toBe(true);
    expect(registered.canTurn?.(-1)).toBe(true);
    const next = await registered.turn?.(1);
    expect(turnTo).toHaveBeenCalledWith(3);
    // The edge of the next page is the first item this list draws there.
    expect(next).toBe("a");

    // The list answers with the rows it registered.
    expect(registered.items()).toContain("b");
    expect(registered.items()).not.toContain("z");

    view.unmount();
    expect(pager).toBeNull();
  });

  it("refuses a turn past the end", async () => {
    let pager: ListPager | null = null;
    render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 1,
        total: 2,
        onPage: vi.fn(),
        registerPager: (registered: ListPager) => {
          pager = registered;
        },
        turn: {
          canTurn: (page: number) => page >= 1 && page <= 2,
          turnTo: vi.fn(),
        },
      })
    );

    const registered = pager as unknown as ListPager;
    expect(registered.canTurn?.(-1)).toBe(false);
    await expect(registered.turn?.(-1)).resolves.toBeNull();
  });

  it("owns the rows it registered", async () => {
    let pager: ListPager | null = null;
    const mine = { id: "mine" };
    const other = { id: "other" };
    render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 40,
        total: 1,
        items: [mine],
        onPage: vi.fn(),
        registerPager: (registered: ListPager) => {
          pager = registered;
        },
        turn: {
          canTurn: () => false,
          turnTo: vi.fn(),
        },
      })
    );

    const registered = pager as unknown as ListPager;
    expect(registered.items()).toContain(mine);
    expect(registered.items()).not.toContain(other);
  });
});
