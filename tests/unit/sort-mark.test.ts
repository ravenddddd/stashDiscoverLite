// @vitest-environment jsdom
/**
 * The sort menu's plugin mark.
 *
 * A key that is the plugin's own draws the Discover glyph beside its label,
 * so it is told apart from Stash's vocabulary; a host key stays plain. The
 * menu itself is a copied native component, so the test stubs only the glyph
 * it asks Font Awesome for.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { SortBySelect } from "@/native/components/List/SortBySelect";
import { installFontAwesome } from "../helpers/native-stubs";

beforeEach(() => {
  installFontAwesome({
    faSatelliteDish: { iconName: "satellite-dish" },
  });
});

afterEach(cleanup);

function renderSelect(): HTMLElement {
  return render(
    React.createElement(SortBySelect, {
      sortBy: "marked",
      sortDirection: "desc",
      options: [
        { value: "date", messageID: "date" },
        { value: "marked", messageID: "", label: "Marked", plugin: true },
      ],
      onChangeSortBy: () => undefined,
      onChangeSortDirection: () => undefined,
    })
  ).container;
}

describe("the sort menu", () => {
  it("draws the Discover glyph on the plugin key and not on the host key", () => {
    const container = renderSelect();
    const items = [...container.querySelectorAll(".dropdown-item")];
    expect(items).toHaveLength(2);
    const mark = container.querySelector(
      ".dropdown-item .sdl-plugin-mark[data-icon='satellite-dish']"
    );
    expect(mark).not.toBeNull();
    expect(
      container.querySelectorAll(".dropdown-item .sdl-plugin-mark")
    ).toHaveLength(1);
    expect(mark?.parentElement?.textContent).toContain("Marked");
  });
});
