// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCarousel } from "@/features/dialog/carousel/state";
import { setSceneActionHandlers } from "@/features/dialog/actions/row";
import { dialogState } from "@/features/dialog/dialog-state";
import {
  SceneDialog,
  dismissSceneDialog,
  presentSceneDialog,
  setSceneDialogHandlers,
} from "@/features/dialog/scene-dialog";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

const onClose = vi.fn();
const onPrev = vi.fn(() => true);
const onNext = vi.fn(() => true);
const want = vi.fn();
const hide = vi.fn();

/**
 * The smallest React-Bootstrap Modal: the parts the frame uses, with the same
 * class names, and `show={false}` rendering nothing. The header renders the
 * close button the real component adds for `closeButton`, wired to the dialog's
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
    React.createElement("div", { className: "modal-dialog" }, props.children)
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
// The frame registers its body through a ref; a plain function component
// would drop it and the swipe/scroll helpers would see no element.
const BodyStub = React.forwardRef(
  (props: Record<string, unknown>, ref: unknown): unknown =>
    React.createElement("div", { className: "modal-body", ref }, props.children)
);
const ModalBootstrap = Object.assign(modalStub, {
  Header: headerStub,
  Body: BodyStub,
  Footer: withChildren("div", "modal-footer"),
  Title: withChildren("h4", "modal-title"),
});

function open(nav: {
  title?: string;
  canPrev?: boolean;
  canNext?: boolean;
}): void {
  act(() => {
    presentSceneDialog({
      title: nav.title ?? "",
      canPrev: nav.canPrev,
      canNext: nav.canNext,
    });
  });
}

/** One horizontal swipe over `target` (the body by default). */
function swipe(fromX: number, toX: number, target?: Element | null): void {
  const body = document.querySelector(".modal-body") as HTMLElement;
  const start = new Event("touchstart", { bubbles: true });
  Object.defineProperty(start, "touches", {
    value: [{ clientX: fromX, clientY: 100 }],
  });
  (target ?? body).dispatchEvent(start);
  const end = new Event("touchend", { bubbles: true });
  Object.defineProperty(end, "touches", { value: [] });
  Object.defineProperty(end, "changedTouches", {
    value: [{ clientX: toX, clientY: 100 }],
  });
  (target ?? body).dispatchEvent(end);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  document.body.innerHTML = "";
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  // The stub namespace from setup-dom stays: the frame's Modal parts are its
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
  setSceneDialogHandlers({ onClose, onPrev, onNext });
  setSceneActionHandlers({
    search: vi.fn(),
    refresh: vi.fn(),
    refetchShots: vi.fn(),
    scrapeShots: vi.fn(),
    hide,
    want,
    wanted: () => false,
    hidden: () => false,
  });
  act(() => {
    dismissSceneDialog();
  });
  render(React.createElement(SceneDialog, null));
});

afterEach(() => {
  dialogState.item = null;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the dialog frame", () => {
  it("renders nothing until opened, then the native modal and body", () => {
    expect(document.querySelector(".sdl-scene-dialog")).toBeNull();

    open({ title: "A Scene" });

    expect(document.querySelector(".sdl-scene-dialog")).not.toBeNull();
    expect(document.querySelector(".modal-title")?.textContent).toBe("A Scene");
    expect(document.querySelector(".modal-body")).not.toBeNull();
    expect(document.querySelector(".modal-footer")).not.toBeNull();
    // The body is React: carousel, details and search, no DOM hosts.
    expect(document.querySelector(".modal-body .sdl-carousel")).not.toBeNull();
    expect(document.querySelector(".modal-body .detail-group")).not.toBeNull();
    expect(
      document.querySelector(".modal-body .sdl-search-panel")
    ).not.toBeNull();
    expect(document.querySelector(".sdl-dialog-body-host")).toBeNull();
  });

  it("mounts the search panel for an owned scene too", () => {
    // The action row offers the search on owned scenes; the body must keep
    // the panel mounted or the request never finds its consumer.
    dialogState.item = {
      state: "owned",
      endpoint: "https://box.test/graphql",
      scene: { id: "s1" },
    };
    open({ title: "An Owned Scene" });
    expect(
      document.querySelector(".modal-body .sdl-search-panel")
    ).not.toBeNull();
  });

  it("shows the fetching-shots label until the gallery answers", () => {
    open({ title: "A Scene" });
    expect(
      document.querySelector(".sdl-carousel-shots-loading")
    ).not.toBeNull();

    // The corner badge needs an image on the stage; the empty hero has its
    // own "no cover" branch.
    act(() => {
      useCarousel.getState().setImages(["https://img.example/a.jpg"]);
      useCarousel.getState().setShots("none", { reason: "nosource", rule: "" });
    });
    expect(document.querySelector(".sdl-carousel-shots-loading")).toBeNull();
    const button = document.querySelector(".sdl-carousel-noshots-action");
    expect(button?.querySelector(".sdl-carousel-noshots")?.textContent).toBe(
      "No screenshots"
    );
    // Test DOM has no matchMedia, so Tip falls back to the title attribute.
    expect(button?.getAttribute("title")).toBe(
      "No screenshot rule matches this scene's links"
    );
  });

  it("remounts the body for every open", () => {
    open({});
    const panel = document.querySelector(".sdl-search-panel");
    panel?.setAttribute("data-test", "old");
    open({ canPrev: true });
    expect(
      document.querySelector(".sdl-search-panel")?.getAttribute("data-test")
    ).toBeNull();
  });

  it("leaves no scrollbar bookkeeping on the body after it closes", () => {
    open({});
    expect(document.body.classList.contains("sdl-dialog-metrics")).toBe(true);

    act(() => {
      dismissSceneDialog();
    });
    expect(document.body.classList.contains("sdl-dialog-metrics")).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue("--sdl-scrollbar-width")
    ).toBe("");
  });

  it("keeps the gutter until the host drops modal-open", async () => {
    open({});
    document.body.classList.add("modal-open");

    act(() => {
      dismissSceneDialog();
    });
    // The host still hides the scrollbar during the fade; dropping the
    // padding now would widen the page and it would snap back after.
    expect(document.body.classList.contains("sdl-dialog-metrics")).toBe(true);

    document.body.classList.remove("modal-open");
    await Promise.resolve();
    expect(document.body.classList.contains("sdl-dialog-metrics")).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue("--sdl-scrollbar-width")
    ).toBe("");
  });

  it("closes from the header's close button", () => {
    open({});
    act(() => {
      (document.querySelector(".modal-header .close") as HTMLElement).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows scene arrows only with several scenes and disables them at the ends", () => {
    open({ canNext: true });
    const prev = document.querySelector(
      ".sdl-dialog-nav-prev"
    ) as HTMLButtonElement;
    const next = document.querySelector(
      ".sdl-dialog-nav-next"
    ) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    act(() => {
      next.click();
    });
    expect(onNext).toHaveBeenCalled();

    act(() => {
      dismissSceneDialog();
    });
    open({});
    expect(document.querySelector(".sdl-dialog-nav")).toBeNull();
  });

  it("shows the arrows on a one-card page with a neighbour", () => {
    open({ canNext: true });
    const prev = document.querySelector(
      ".sdl-dialog-nav-prev"
    ) as HTMLButtonElement;
    const next = document.querySelector(
      ".sdl-dialog-nav-next"
    ) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
  });

  it("places the arrows against the settled dialog box, not the entrance translate", () => {
    open({ canPrev: true, canNext: true });
    const dialog = document.querySelector(
      ".sdl-scene-dialog .modal-dialog"
    ) as HTMLElement;
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      left: 150,
      right: 850,
      top: -25.5,
      height: 851,
    } as DOMRect);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      transform: "matrix(1, 0, 0, 1, 0, -50)",
    } as CSSStyleDeclaration);

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    const prev = document.querySelector(".sdl-dialog-nav-prev") as HTMLElement;
    const next = document.querySelector(".sdl-dialog-nav-next") as HTMLElement;
    expect(prev.style.top).toBe("428px");
    expect(prev.style.left).toBe("96px");
    expect(next.style.left).toBe("860px");
  });

  it("closes on Escape", () => {
    open({ canPrev: true, canNext: true });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("turns the scene on a horizontal body swipe", () => {
    open({ canPrev: true, canNext: true });
    act(() => swipe(200, 100));
    expect(onNext).toHaveBeenCalledTimes(1);
    act(() => swipe(100, 200));
    expect(onPrev).toHaveBeenCalledTimes(1);
  });

  it("leaves a sideways swipe to the element that scrolls it", () => {
    // The search results table and the performer row scroll horizontally on a
    // phone; the gesture belongs to them, or the last column is unreachable.
    open({ canPrev: true, canNext: true });
    const row = document.createElement("div");
    row.style.overflowX = "auto";
    Object.defineProperty(row, "scrollWidth", { value: 640 });
    Object.defineProperty(row, "clientWidth", { value: 320 });
    document.querySelector(".modal-body")?.appendChild(row);

    act(() => swipe(200, 100, row));

    expect(onNext).not.toHaveBeenCalled();
    row.remove();
  });

  it("leaves the keys to a dialog stacked over it", () => {
    open({ canPrev: true, canNext: true });
    const stacked = document.createElement("div");
    stacked.className = "sdl-stacked-dialog";
    document.body.appendChild(stacked);
    try {
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      stacked.remove();
    }
  });
});
