// @vitest-environment jsdom
/**
 * The bridge's debounce: a delayed call belongs to the component that
 * scheduled it, and unmounting cancels it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { useDebounce } from "@/native/stash";
import { installReactDom } from "./helpers/react-dom";

function Probe(props: { fn: () => void }): unknown {
  const call = useDebounce(props.fn, 100);
  React.useEffect(() => {
    call();
  }, [call]);
  return null;
}

beforeEach(() => {
  installReactDom();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useDebounce", () => {
  it("fires once after the delay", () => {
    const fn = vi.fn();
    renderTree(React.createElement(Probe, { fn }));
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(150);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending call when the component unmounts", () => {
    const fn = vi.fn();
    const tree = renderTree(React.createElement(Probe, { fn }));
    tree.unmount();
    vi.advanceTimersByTime(150);
    expect(fn).not.toHaveBeenCalled();
  });
});
