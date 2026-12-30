// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { TabCount } from "@/features/entities/panel";
import { installReactDom } from "./helpers/react-dom";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
});

describe("TabCount", () => {
  it("keeps the previous count while the same entity reloads", () => {
    const view = render(
      React.createElement(TabCount, {
        count: 5,
        loading: false,
        entityKey: "a",
      })
    );
    expect(view.container.textContent).toBe("5");

    view.rerender(
      React.createElement(TabCount, {
        count: null,
        loading: true,
        entityKey: "a",
      })
    );
    expect(view.container.textContent).toBe("5");

    view.rerender(
      React.createElement(TabCount, {
        count: 7,
        loading: false,
        entityKey: "a",
      })
    );
    expect(view.container.textContent).toBe("7");
  });

  it("drops the count across entities and after a failed load", () => {
    const view = render(
      React.createElement(TabCount, {
        count: 5,
        loading: false,
        entityKey: "a",
      })
    );
    // The old page is still attached on the entity change's first render.
    view.rerender(
      React.createElement(TabCount, {
        count: 5,
        loading: false,
        entityKey: "b",
      })
    );
    expect(view.container.textContent).toBe("");

    view.rerender(
      React.createElement(TabCount, {
        count: null,
        loading: true,
        entityKey: "b",
      })
    );
    expect(view.container.textContent).toBe("");

    view.rerender(
      React.createElement(TabCount, {
        count: 9,
        loading: false,
        entityKey: "b",
      })
    );
    expect(view.container.textContent).toBe("9");

    view.rerender(
      React.createElement(TabCount, {
        count: null,
        loading: false,
        entityKey: "b",
      })
    );
    expect(view.container.textContent).toBe("");
  });

  it("shows no badge before the first page arrives", () => {
    const view = render(
      React.createElement(TabCount, {
        count: null,
        loading: true,
        entityKey: "a",
      })
    );
    expect(view.container.textContent).toBe("");
  });
});
