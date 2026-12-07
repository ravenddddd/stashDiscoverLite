// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCarousel } from "@/features/modal/carousel/state";
import { setSceneActionHandlers } from "@/features/modal/actions/actions";
import {
  SceneModal,
  closeSceneModal,
  openSceneModal,
  setSceneModalHandlers,
} from "@/features/modal/scene-modal";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

const onClose = vi.fn();
const onPrev = vi.fn(() => true);
const onNext = vi.fn(() => true);
const want = vi.fn();
const ignore = vi.fn();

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
  upcoming?: boolean;
}): void {
  act(() => {
    openSceneModal({
      index: nav.index,
      count: nav.count,
      title: nav.title ?? "",
      upcoming: nav.upcoming,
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
  // The stub namespace from setup-dom stays: the header's badge is one of its
  // components, and replacing the namespace wholesale would draw nothing.
  const api = (
    window as unknown as {
      PluginApi: { libraries?: Record<string, unknown> };
    }
  ).PluginApi;
  const bootstrap = (api.libraries?.Bootstrap ?? {}) as Record<string, unknown>;
  api.libraries = {
    ...(api.libraries ?? {}),
    Bootstrap: { ...bootstrap, Modal: ModalBootstrap },
  };
  setSceneModalHandlers({ onClose, onPrev, onNext });
  setSceneActionHandlers({
    search: vi.fn(),
    refresh: vi.fn(),
    ignore,
    want,
    wanted: () => false,
    ignored: () => false,
  });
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
  it("marks a scene that is not out yet in the header", () => {
    open({ index: 0, count: 1, title: "Soon", upcoming: true });
    const badge = document.querySelector(".modal-title .sdl-modal-upcoming");
    expect(badge?.textContent).toBe("Preview");
    // At the head of the title, not trailing it.
    expect(document.querySelector(".modal-title")?.firstElementChild).toBe(
      badge
    );
    expect(document.querySelector(".modal-title")?.textContent).toBe(
      "PreviewSoon"
    );
    // The title is its own box: the header lays the badge and the text out as
    // two flex items, so the badge centres against the line box.
    expect(
      document.querySelector(".modal-title .sdl-modal-title-text")?.textContent
    ).toBe("Soon");

    open({ index: 0, count: 1, title: "Out" });
    expect(document.querySelector(".sdl-modal-upcoming")).toBeNull();
  });

  it("renders nothing until opened, then the native modal and body", () => {
    expect(document.querySelector(".sdl-scene-modal")).toBeNull();

    open({ index: -1, count: 0, title: "A Scene" });

    expect(document.querySelector(".sdl-scene-modal")).not.toBeNull();
    expect(document.querySelector(".modal-title")?.textContent).toBe("A Scene");
    expect(document.querySelector(".modal-body")).not.toBeNull();
    expect(document.querySelector(".modal-footer")).not.toBeNull();
    // The body is React: carousel, details and search, no DOM hosts.
    expect(document.querySelector(".modal-body .sdl-carousel")).not.toBeNull();
    expect(document.querySelector(".modal-body .detail-group")).not.toBeNull();
    expect(
      document.querySelector(".modal-body .sdl-search-panel")
    ).not.toBeNull();
    expect(document.querySelector(".sdl-modal-body-host")).toBeNull();
  });

  it("shows the fetching-shots label until the gallery answers", () => {
    open({ index: 0, count: 1, title: "A Scene" });
    expect(
      document.querySelector(".sdl-carousel-shots-loading")
    ).not.toBeNull();

    // The corner badge needs an image on the stage; the empty hero has its
    // own "no cover" branch.
    act(() => {
      useCarousel.getState().setImages(["https://img.example/a.jpg"]);
      useCarousel.getState().setShots("none");
    });
    expect(document.querySelector(".sdl-carousel-shots-loading")).toBeNull();
    expect(document.querySelector(".sdl-carousel-noshots")?.textContent).toBe(
      "No screenshots"
    );
  });

  it("remounts the body for every open", () => {
    open({ index: 0, count: 1 });
    const panel = document.querySelector(".sdl-search-panel");
    panel?.setAttribute("data-test", "old");
    open({ index: 1, count: 2 });
    expect(
      document.querySelector(".sdl-search-panel")?.getAttribute("data-test")
    ).toBeNull();
  });

  it("leaves no scrollbar bookkeeping on the body after it closes", () => {
    open({ index: 0, count: 1 });
    expect(document.body.classList.contains("sdl-modal-metrics")).toBe(true);

    act(() => {
      closeSceneModal();
    });
    expect(document.body.classList.contains("sdl-modal-metrics")).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue("--sdl-scrollbar-width")
    ).toBe("");
  });

  it("keeps the gutter until the host drops modal-open", async () => {
    open({ index: 0, count: 1 });
    document.body.classList.add("modal-open");

    act(() => {
      closeSceneModal();
    });
    // The host still hides the scrollbar during the fade; dropping the
    // padding now would widen the page and it would snap back after.
    expect(document.body.classList.contains("sdl-modal-metrics")).toBe(true);

    document.body.classList.remove("modal-open");
    await Promise.resolve();
    expect(document.body.classList.contains("sdl-modal-metrics")).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue("--sdl-scrollbar-width")
    ).toBe("");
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
      ".sdl-modal-nav-prev"
    ) as HTMLButtonElement;
    const next = document.querySelector(
      ".sdl-modal-nav-next"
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
    expect(document.querySelector(".sdl-modal-nav")).toBeNull();
  });

  it("closes on Escape", () => {
    open({ index: 1, count: 3 });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("leaves the keys to a dialog stacked over it", () => {
    open({ index: 1, count: 3 });
    const stacked = document.createElement("div");
    stacked.className = "sdl-stacked-dialog";
    document.body.appendChild(stacked);
    try {
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowRight",
            ctrlKey: true,
            bubbles: true,
          })
        );
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(onNext).not.toHaveBeenCalled();
    } finally {
      stacked.remove();
    }
  });

  it("moves between scenes with a modifier plus a horizontal arrow", () => {
    open({ index: 1, count: 3 });
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          ctrlKey: true,
          bubbles: true,
        })
      );
    });
    expect(onNext).toHaveBeenCalledTimes(1);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          shiftKey: true,
          bubbles: true,
        })
      );
    });
    expect(onPrev).toHaveBeenCalledTimes(1);
  });

  it("moves the carousel with the plain horizontal keys, wrapping", () => {
    act(() => {
      useCarousel.getState().reset(["a", "b", "c"]);
    });
    open({ index: 1, count: 3 });
    const press = (key: string) => {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true })
        );
      });
    };
    press("ArrowRight");
    expect(useCarousel.getState().index).toBe(1);
    press("ArrowRight");
    expect(useCarousel.getState().index).toBe(2);
    // The last image wraps around to the first.
    press("ArrowRight");
    expect(useCarousel.getState().index).toBe(0);
    press("ArrowLeft");
    expect(useCarousel.getState().index).toBe(2);
    // Strict mapping: the scenes never move on the plain horizontal keys.
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it("wants and ignores with a modifier plus a vertical arrow", () => {
    open({ index: 1, count: 3 });
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          ctrlKey: true,
          bubbles: true,
        })
      );
    });
    expect(want).toHaveBeenCalledTimes(1);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          shiftKey: true,
          bubbles: true,
        })
      );
    });
    expect(ignore).toHaveBeenCalledTimes(1);
  });

  it("leaves a single image without a carousel move", () => {
    act(() => {
      useCarousel.getState().reset(["only"]);
    });
    open({ index: 1, count: 3 });
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(useCarousel.getState().index).toBe(0);
    expect(onNext).not.toHaveBeenCalled();
  });

  it("leaves the arrow keys alone while typing", () => {
    open({ index: 1, count: 3 });
    const input = document.createElement("input");
    document.body.appendChild(input);
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          ctrlKey: true,
          bubbles: true,
        })
      );
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          ctrlKey: true,
          bubbles: true,
        })
      );
    });
    expect(onNext).not.toHaveBeenCalled();
    expect(ignore).not.toHaveBeenCalled();
  });
});
