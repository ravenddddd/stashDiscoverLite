// @vitest-environment jsdom
/**
 * The `/` shortcut: one binding per mounted search box, and an unmount that
 * removes only its own handler.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { ListFilterModel } from "@/native/filter/filter";
import { SearchTermInput } from "@/native/filter/SearchTermInput";

type Handler = (event: KeyboardEvent) => void;
const keys = new Map<string, Set<Handler>>();
const mousetrap = {
  bind(key: string, handler: Handler): void {
    if (!keys.has(key)) keys.set(key, new Set());
    keys.get(key)?.add(handler);
  },
  unbind(key: string, handler?: Handler): void {
    const set = keys.get(key);
    if (!set) return;
    if (handler) set.delete(handler);
    else set.clear();
  },
};

function installMousetrap(): void {
  const target = window as unknown as {
    PluginApi?: { libraries?: Record<string, unknown> };
  };
  const api = target.PluginApi ?? {};
  api.libraries = { ...(api.libraries ?? {}), Mousetrap: mousetrap };
  target.PluginApi = api;
}

beforeEach(() => {
  installReactDom();
  installMousetrap();
  keys.clear();
});

afterEach(cleanup);

function mount(): ReturnType<typeof render> {
  return render(
    React.createElement(SearchTermInput, {
      filter: new ListFilterModel(),
      onFilterUpdate: () => undefined,
    })
  );
}

describe("SearchTermInput's slash key", () => {
  it("binds once per mount and unbinds only its own handler", () => {
    const first = mount();
    const second = mount();
    expect(keys.get("/")?.size).toBe(2);

    // The sidebar's box and the dialog's box can be mounted together; one
    // unmount must not take the other's handler (or the host's).
    first.unmount();
    expect(keys.get("/")?.size).toBe(1);

    second.unmount();
    expect(keys.get("/")?.size ?? 0).toBe(0);
  });
});
