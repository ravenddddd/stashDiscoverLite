// @vitest-environment jsdom
/**
 * The bridge must repaint when Stash's own messages land, not only when its
 * language tag changes: the catalog is imported asynchronously, so the tag
 * moves first and the formatter (and every native string) follows later.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installIntlBridge,
  LOCALE_CHANGED_EVENT,
  setLocale,
  setNativeFormatter,
} from "@/lib/i18n";

type Effect = { deps: unknown[]; run: () => void };

function fakeBridge(useIntl: () => unknown): {
  render: () => Effect[];
} {
  const effects: Effect[] = [];
  const React = {
    createElement: (
      type: unknown,
      props: unknown,
      ...children: unknown[]
    ) => ({ type, props, children }),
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
  setNativeFormatter(null);
});

describe("the Intl bridge", () => {
  it("repaints again when the messages arrive after the language tag", () => {
    const older = () => "Settings";
    const newer = () => "设置";
    let current = older;
    const bridge = fakeBridge(() => ({
      locale: "zh-CN",
      formatMessage: current,
    }));

    const first = bridge.render();
    expect(first).toHaveLength(1);
    expect(first[0]?.deps).toEqual(["zh-CN", older]);

    // The provider's messages change; the tag does not.
    current = newer;
    const second = bridge.render();
    expect(second).toHaveLength(1);
    expect(second[0]?.deps).toEqual(["zh-CN", newer]);

    const seen = vi.fn();
    window.addEventListener(LOCALE_CHANGED_EVENT, seen);
    second[0]?.run();
    vi.runAllTimers();
    window.removeEventListener(LOCALE_CHANGED_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
