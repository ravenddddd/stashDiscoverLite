// @vitest-environment jsdom
/**
 * The zoom shortcuts: one pair of handlers per mount, reading the current
 * zoom, and an unmount that removes only its own — the host and other plugins
 * keep whatever they bound on the same keys.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import {
  boundCount,
  clearMousetrap,
  installMousetrap,
  mousetrap,
  pressKey,
} from "./helpers/mousetrap";
import { useZoomKeybinds } from "@/native/components/List/ZoomSlider";

function Probe(props: {
  zoomIndex: number | undefined;
  onChangeZoom: (value: number) => void;
}): null {
  useZoomKeybinds(props);
  return null;
}

beforeEach(() => {
  installReactDom();
  installMousetrap();
  clearMousetrap();
});

afterEach(cleanup);

describe("the zoom keybinds", () => {
  it("bind once, follow the latest zoom, and unbind only their own", () => {
    const host = vi.fn();
    mousetrap.bind("+", host);
    const change = vi.fn();
    const view = render(
      React.createElement(Probe, { zoomIndex: 1, onChangeZoom: change })
    );
    expect(boundCount("+")).toBe(2);
    expect(boundCount("-")).toBe(1);

    // A render must not rebind or drop the host's handler.
    view.rerender(
      React.createElement(Probe, { zoomIndex: 2, onChangeZoom: change })
    );
    expect(boundCount("+")).toBe(2);

    act(() => pressKey("+"));
    expect(change).toHaveBeenCalledWith(3);
    act(() => pressKey("-"));
    expect(change).toHaveBeenCalledWith(1);

    view.unmount();
    expect(boundCount("+")).toBe(1);
    expect(boundCount("-")).toBe(0);

    // The host's shortcut still works.
    host.mockClear();
    act(() => pressKey("+"));
    expect(host).toHaveBeenCalledTimes(1);
  });
});
