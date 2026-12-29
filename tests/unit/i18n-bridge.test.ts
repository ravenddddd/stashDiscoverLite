// @vitest-environment jsdom
/**
 * The bridge reads Stash's language tag and repaints the parts outside React
 * when it changes. The plugin's own catalogs answer every message, so the
 * host's message import has no part in it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLocale,
  installIntlBridge,
  LOCALE_CHANGED_EVENT,
  setLocale,
} from "@/lib/i18n";

type Effect = { deps: unknown[]; run: () => void };

function fakeBridge(useIntl: () => unknown): {
  render: () => Effect[];
} {
  const effects: Effect[] = [];
  const React = {
    createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
      type,
      props,
      children,
    }),
    Fragment: "fragment",
    useEffect: (run: () => void, deps: unknown[]) => {
      effects.push({ run, deps });
    },
  };
  let before: ((...args: unknown[]) => unknown[]) | undefined;
  installIntlBridge({
    React,
    patch: {
      before: (_name: string, fn: (...args: unknown[]) => unknown[]) => {
        before = fn;
      },
    },
    libraries: { Intl: { useIntl } },
  } as unknown as Parameters<typeof installIntlBridge>[0]);
  const args = before?.({ children: "app" }) as [
    { children: { children: [unknown, unknown] } },
  ];
  const bridge = args[0].children.children[0] as {
    type: () => null;
  };
  return {
    render: () => {
      effects.length = 0;
      bridge.type();
      return effects;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  setLocale("");
});

describe("the Intl bridge", () => {
  it("repaints the parts outside React when the language tag changes", () => {
    const bridge = fakeBridge(() => ({ locale: "zh-CN" }));
    const seen = vi.fn();
    window.addEventListener(LOCALE_CHANGED_EVENT, seen);

    const first = bridge.render();
    // The render sees the new locale at once, before the effect announces it.
    expect(getLocale()).toBe("zh-CN");
    expect(seen).not.toHaveBeenCalled();
    expect(first).toHaveLength(1);
    expect(first[0]?.deps).toEqual(["zh-CN"]);

    // A second render at the same tag does not ask for another repaint.
    const second = bridge.render();
    expect(second).toHaveLength(1);
    expect(second[0]?.deps).toEqual(["zh-CN"]);

    second[0]?.run();
    vi.runAllTimers();
    window.removeEventListener(LOCALE_CHANGED_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
