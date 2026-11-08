// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SceneModal,
  closeSceneModal,
  openSceneModal,
  setSceneModalHandlers,
} from "@/features/modal/ui/scene-modal";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

const onClose = vi.fn();
const onPrev = vi.fn(() => true);
const onNext = vi.fn(() => true);

/**
 * The smallest React-Bootstrap Modal: the parts the frame uses, with the same
 * class names, and `show={false}` rendering nothing. The header renders the
 * close button the real component adds for `closeButton`, wired to the modal's
 * `onHide` the way Bootstrap's ModalContext does.
 */
let modalOnHide: (() => void) | undefined;
function modalStub(props: Record<string, unknown>): unknown {
  modalOnHide = props.onHide as (() => void) | undefined;
  if (!props.show) return null;
  return React.createElement(
    "div",
    {
      className: ["modal show", props.className].filter(Boolean).join(" "),
    },
    props.children
  );
}
function withChildren(tag: string, className: string) {
  const component = (props: Record<string, unknown>) =>
    React.createElement(tag, { className }, props.children);
  return component;
}
function headerStub(props: Record<string, unknown>): unknown {
  const close = props.closeButton
    ? React.createElement(
        "button",
        {
          type: "button",
          className: "close",
          "aria-label": String(props.closeLabel ?? "Close"),
          onClick: () => modalOnHide?.(),
        },
        React.createElement("span", { "aria-hidden": "true" }, "×")
      )
    : null;
  return React.createElement(
    "div",
    { className: "modal-header" },
    props.children,
    close
  );
}
const ModalBootstrap = Object.assign(modalStub, {
  Header: headerStub,
  Body: withChildren("div", "modal-body"),
  Footer: withChildren("div", "modal-footer"),
  Title: withChildren("h4", "modal-title"),
});

function open(nav: {
  index: number;
  count: number;
  title?: string;
  label?: string;
}): void {
  act(() => {
    openSceneModal({
      index: nav.index,
      count: nav.count,
      title: nav.title ?? "",
      label: nav.label ?? "",
    });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  document.body.innerHTML = "";
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  (
    window as unknown as {
      PluginApi: { libraries?: Record<string, unknown> };
    }
  ).PluginApi.libraries = { Bootstrap: { Modal: ModalBootstrap } };
  setSceneModalHandlers({ onClose, onPrev, onNext });
  act(() => {
    closeSceneModal();
  });
  render(React.createElement(SceneModal, null));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the modal frame", () => {
  it("renders nothing until opened, then the native modal and body", () => {
    expect(document.querySelector(".sdr-scene-modal")).toBeNull();

    open({ index: -1, count: 0, title: "A Scene" });

    expect(document.querySelector(".sdr-scene-modal")).not.toBeNull();
    expect(document.querySelector(".modal-title")?.textContent).toBe("A Scene");
    expect(document.querySelector(".modal-body")).not.toBeNull();
    expect(document.querySelector(".modal-footer")).not.toBeNull();
    // The body is React: carousel, details and search, no DOM hosts.
    expect(document.querySelector(".modal-body .sdr-carousel")).not.toBeNull();
    expect(document.querySelector(".modal-body .detail-group")).not.toBeNull();
    expect(
      document.querySelector(".modal-body .sdr-search-panel")
    ).not.toBeNull();
    expect(document.querySelector(".sdr-modal-body-host")).toBeNull();
  });

  it("remounts the body for every open", () => {
    open({ index: 0, count: 1 });
    const panel = document.querySelector(".sdr-search-panel");
    panel?.setAttribute("data-test", "old");
    open({ index: 1, count: 2 });
    expect(
      document.querySelector(".sdr-search-panel")?.getAttribute("data-test")
    ).toBeNull();
  });

  it("closes from the header's close button", () => {
    open({ index: -1, count: 0 });
    act(() => {
      (document.querySelector(".modal-header .close") as HTMLElement).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows scene arrows only with several scenes and disables them at the ends", () => {
    open({ index: 0, count: 3 });
    const prev = document.querySelector(
      ".sdr-modal-nav-prev"
    ) as HTMLButtonElement;
    const next = document.querySelector(
      ".sdr-modal-nav-next"
    ) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    act(() => {
      next.click();
    });
    expect(onNext).toHaveBeenCalled();

    act(() => {
      closeSceneModal();
    });
    open({ index: -1, count: 0 });
    expect(document.querySelector(".sdr-modal-nav")).toBeNull();
  });

  it("closes on Escape and navigates with the arrow keys", () => {
    open({ index: 1, count: 3 });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(onNext).toHaveBeenCalled();
  });

  it("leaves the arrow keys alone while typing", () => {
    open({ index: 1, count: 3 });
    const input = document.createElement("input");
    document.body.appendChild(input);
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(onNext).not.toHaveBeenCalled();
  });

  it("closes on a backdrop click but not on a drag", () => {
    open({ index: -1, count: 0 });
    const modal = document.querySelector(".sdr-scene-modal") as HTMLElement;

    act(() => {
      modal.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          clientX: 10,
          clientY: 10,
        })
      );
      modal.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          detail: 1,
          clientX: 10,
          clientY: 10,
        })
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      modal.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          clientX: 10,
          clientY: 10,
        })
      );
      modal.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          detail: 1,
          clientX: 40,
          clientY: 10,
        })
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
