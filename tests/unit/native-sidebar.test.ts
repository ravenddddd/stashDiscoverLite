// @vitest-environment jsdom
/**
 * The filter pane's outside-click close, on the phone layout where the pane
 * floats over the list and a tap beside it hides it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { Sidebar } from "@/native/components/Shared/Sidebar";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(hide: boolean, onHide: () => void): HTMLElement {
  return render(
    React.createElement(
      Sidebar,
      { hide, onHide },
      React.createElement("span", null, "pane")
    )
  ).container;
}

describe("Sidebar outside click", () => {
  it("hides an open pane when the reader taps beside it", () => {
    const onHide = vi.fn();
    mount(false, onHide);
    fireEvent.mouseDown(document.body);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it("does nothing while the pane is hidden", () => {
    const onHide = vi.fn();
    mount(true, onHide);
    fireEvent.mouseDown(document.body);
    expect(onHide).not.toHaveBeenCalled();
  });

  it("ignores a tap inside the pane", () => {
    const onHide = vi.fn();
    const container = mount(false, onHide);
    fireEvent.mouseDown(container.querySelector(".sidebar") as Element);
    expect(onHide).not.toHaveBeenCalled();
  });

  it("ignores the toolbar's own toggle", () => {
    const onHide = vi.fn();
    const container = mount(false, onHide);
    const toggle = document.createElement("button");
    toggle.className = "ignore-sidebar-outside-click";
    container.appendChild(toggle);
    fireEvent.mouseDown(toggle);
    expect(onHide).not.toHaveBeenCalled();
  });
});
