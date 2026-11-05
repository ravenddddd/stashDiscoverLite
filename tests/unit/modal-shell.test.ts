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
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

type Root = { render(node: unknown): void; unmount(): void };
let container: HTMLElement;
let root: Root;

const onClose = vi.fn();
const onPrev = vi.fn(() => true);
const onNext = vi.fn(() => true);
const mountBody = vi.fn();

function open(nav: { index: number; count: number }): void {
  act(() => {
    openSceneModal(nav);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  document.body.innerHTML = "";
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  setSceneModalHandlers({ onClose, onPrev, onNext, mountBody });
  act(() => {
    closeSceneModal();
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(React.createElement(SceneModal, null));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.useRealTimers();
});

describe("the modal frame", () => {
  it("renders nothing until opened, then the overlay and body", () => {
    expect(document.querySelector(".sdr-modal-overlay")).toBeNull();

    open({ index: -1, count: 0 });

    expect(document.querySelector(".sdr-modal-overlay")).not.toBeNull();
    expect(document.querySelector(".sdr-modal .sdr-modal-body")).not.toBeNull();
    expect(mountBody).toHaveBeenCalledTimes(1);
    expect(mountBody.mock.calls[0]?.[0]).toBe(
      document.querySelector(".sdr-modal-body")
    );
  });

  it("rebuilds the body on every open", () => {
    open({ index: 0, count: 1 });
    open({ index: 1, count: 2 });
    expect(mountBody).toHaveBeenCalledTimes(2);
  });

  it("closes from the close button", () => {
    open({ index: -1, count: 0 });
    act(() => {
      (document.querySelector(".sdr-modal-close") as HTMLElement).click();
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
    const overlay = document.querySelector(".sdr-modal-overlay") as HTMLElement;

    act(() => {
      overlay.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          clientX: 10,
          clientY: 10,
        })
      );
      overlay.dispatchEvent(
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
      overlay.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          clientX: 10,
          clientY: 10,
        })
      );
      overlay.dispatchEvent(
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
