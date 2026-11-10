// @vitest-environment jsdom
/**
 * The list shell the tab, the drill views and the entity lists draw in.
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
import type { ListPager } from "@/ui/list-pager";
import { SceneListView, SceneGrid } from "@/ui/scene-list";

function StubButton(props: Record<string, unknown>): unknown {
  return React.createElement(
    "button",
    {
      type: "button",
      onClick: props.onClick,
      disabled: props.disabled,
      className: props.className,
    },
    props.children
  );
}

function StubButtonGroup(props: Record<string, unknown>): unknown {
  return React.createElement(
    "div",
    { className: props.className },
    props.children
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: { Button: StubButton, ButtonGroup: StubButtonGroup },
    },
  };
});

afterEach(() => {
  cleanup();
});

function cards(ids: string[]): unknown {
  return React.createElement(
    "div",
    { className: "sdr-card-grid" },
    ids.map((id) =>
      React.createElement("div", { key: id, className: "sdr-scene-card" }, id)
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
    expect(view.container.querySelector(".sdr-card-grid")).toBeNull();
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
    expect(single.container.querySelector(".sdr-tab-footer")).toBeNull();

    const paged = render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 40,
        total: 41,
        onPage: vi.fn(),
      })
    );
    expect(paged.container.querySelector(".sdr-tab-footer")).not.toBeNull();
  });

  it("registers the list for the dialog's page edges", async () => {
    let pager: ListPager | null = null;
    const turnTo = vi.fn();
    const gridRef: { current: HTMLDivElement | null } = { current: null };
    const view = render(
      React.createElement(
        SceneListView,
        {
          page: 2,
          perPage: 1,
          total: 3,
          onPage: vi.fn(),
          gridRef,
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
          {
            gridRef: (element: HTMLDivElement | null) => {
              gridRef.current = element;
            },
          },
          [1, 2, 3].map((n) =>
            React.createElement(
              "div",
              { key: n, className: "sdr-scene-card" },
              String(n)
            )
          )
        )
      )
    );

    expect(pager).not.toBeNull();
    const registered = pager as unknown as ListPager;
    // Page 2 of 3: both edges exist, and the turn names the page.
    expect(registered.canTurn(1)).toBe(true);
    expect(registered.canTurn(-1)).toBe(true);
    const next = await registered.turn(1);
    expect(turnTo).toHaveBeenCalledWith(3);
    expect(next?.textContent).toBe("1");

    // Without `owns`, the list owns every card on the page.
    expect(registered.owns(null)).toBe(true);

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
    expect(registered.canTurn(-1)).toBe(false);
    await expect(registered.turn(-1)).resolves.toBeNull();
  });

  it("lets a list say which cards are its own", async () => {
    let pager: ListPager | null = null;
    const mine = { id: "mine" };
    render(
      React.createElement(SceneListView, {
        page: 1,
        perPage: 40,
        total: 1,
        onPage: vi.fn(),
        registerPager: (registered: ListPager) => {
          pager = registered;
        },
        turn: {
          canTurn: () => false,
          turnTo: vi.fn(),
          owns: (anchor: Element | null) =>
            (anchor as { __sdrItem?: unknown } | null)?.__sdrItem === mine,
        },
      })
    );

    const registered = pager as unknown as ListPager;
    const anchor = { __sdrItem: mine } as unknown as Element;
    expect(registered.owns(anchor)).toBe(true);
    expect(registered.owns(null)).toBe(false);
  });
});
