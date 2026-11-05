// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PerformerCard,
  closePerformerCard,
  openPerformerCard,
  setPerformerCardHandlers,
} from "@/features/modal/ui/performer-card";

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
let pill: HTMLButtonElement;

const loadProfile = vi.fn();
const openWindow = vi.fn();

function input() {
  return {
    pill,
    url: "https://stashdb.org/performers/42",
    image: "https://example.test/avatar.jpg",
    performerId: "42",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  loadProfile.mockResolvedValue({ age: "30", country: "JP" });
  setPerformerCardHandlers({ loadProfile });
  vi.stubGlobal("open", openWindow);
  closePerformerCard();
  document.body.innerHTML = "";
  pill = document.createElement("button");
  document.body.appendChild(pill);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(React.createElement(PerformerCard, null));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.unstubAllGlobals();
});

describe("the floating performer card", () => {
  it("renders nothing while closed", () => {
    expect(document.querySelector(".sdr-performer-card")).toBeNull();
  });

  it("shows the avatar and the backfilled badges", async () => {
    await act(async () => {
      openPerformerCard(input());
    });

    expect(loadProfile).toHaveBeenCalledWith("42");
    const avatar = document.querySelector(
      ".sdr-perf-avatar"
    ) as HTMLImageElement;
    expect(avatar.getAttribute("src")).toBe("https://example.test/avatar.jpg");
    expect(document.querySelector(".sdr-perf-age")?.textContent).toBe("30yo");
    const flag = document.querySelector(
      ".sdr-perf-flag img"
    ) as HTMLImageElement;
    expect(flag.getAttribute("src")).toContain("flagcdn.com/w40/jp.png");
  });

  it("opens the performer page and closes on a click", async () => {
    await act(async () => {
      openPerformerCard(input());
    });
    act(() => {
      (document.querySelector(".sdr-performer-card") as HTMLElement).click();
    });
    expect(openWindow).toHaveBeenCalledWith(
      "https://stashdb.org/performers/42",
      "_blank",
      "noopener,noreferrer"
    );
    expect(document.querySelector(".sdr-performer-card")).toBeNull();
  });

  it("toggles closed when the same pill is pressed again", async () => {
    await act(async () => {
      openPerformerCard(input());
    });
    await act(async () => {
      openPerformerCard(input());
    });
    expect(document.querySelector(".sdr-performer-card")).toBeNull();
  });

  it("hides the badges when the source knows nothing", async () => {
    loadProfile.mockResolvedValue({ age: "", country: "" });
    await act(async () => {
      openPerformerCard(input());
    });
    expect(
      (document.querySelector(".sdr-perf-age") as HTMLElement).style.display
    ).toBe("none");
    expect(
      (document.querySelector(".sdr-perf-flag") as HTMLElement).style.display
    ).toBe("none");
  });
});
