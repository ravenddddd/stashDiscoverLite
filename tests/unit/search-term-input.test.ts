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
import {
  boundCount,
  clearMousetrap,
  installMousetrap,
} from "./helpers/mousetrap";
import { ListFilterModel } from "@/native/models/list-filter/filter";
import { SearchTermInput } from "@/native/components/List/SearchTermInput";

beforeEach(() => {
  installReactDom();
  installMousetrap();
  clearMousetrap();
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
    expect(boundCount("/")).toBe(2);

    // The sidebar's box and the dialog's box can be mounted together; one
    // unmount must not take the other's handler (or the host's).
    first.unmount();
    expect(boundCount("/")).toBe(1);

    second.unmount();
    expect(boundCount("/")).toBe(0);
  });
});
