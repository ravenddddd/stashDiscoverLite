// @vitest-environment jsdom
/**
 * The multi-value picker's option rows.
 *
 * Stash's own react-select is replaced by a stand-in that draws every option
 * through `components.Option`; what this pins is that a group option reaches
 * the shipped row with its cover and muted lines, and a plain option does not
 * change the row Stash gives it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";

import { MultiSelect } from "@/ui/controls/multi-select";

type AnyProps = Record<string, unknown>;

/** The props the stand-in was handed last, for the portal assertions. */
let lastProps: AnyProps = {};

/** The shipped `Option`: everything the caller hands it goes in a wrapper. */
const shippedOption = (props: AnyProps): unknown =>
  React.createElement(
    "div",
    { className: "shipped-option" },
    props.children as unknown
  );

/** A stand-in for react-select: the options, and the picked names. */
const FakeSelect = (props: AnyProps): unknown => {
  lastProps = props;
  const components = (props.components ?? {}) as AnyProps;
  // The real select hands the shipped Option a children node; a select with
  // no custom Option gets the label rendered for it.
  const Option = components.Option as
    | ((inner: AnyProps) => unknown)
    | undefined;
  const options = (props.options ?? []) as AnyProps[];
  return React.createElement(
    "div",
    { className: "fake-select" },
    ...((props.value ?? []) as AnyProps[]).map((picked) =>
      React.createElement(
        "span",
        { key: picked.value, className: "chip" },
        picked.label as string
      )
    ),
    ...options.map((option, index) =>
      Option
        ? React.createElement(Option, { key: index, data: option })
        : React.createElement(
            "div",
            { key: index, className: "shipped-option" },
            option.label as string
          )
    )
  );
};

function mount(options: Array<Record<string, unknown>>): HTMLElement {
  let container: HTMLElement = document.createElement("div");
  act(() => {
    container = renderTree(
      React.createElement(MultiSelect, {
        options,
        value: [],
        onChange: () => undefined,
      })
    ).container;
  });
  return container;
}

beforeEach(() => {
  installReactDom();
  (
    window as unknown as {
      PluginApi: { libraries: Record<string, unknown> };
    }
  ).PluginApi.libraries.ReactSelect = {
    default: FakeSelect,
    components: { Option: shippedOption },
  };
});

afterEach(() => {
  cleanup();
  delete (
    window as unknown as { PluginApi?: { libraries?: Record<string, unknown> } }
  ).PluginApi?.libraries?.ReactSelect;
});

describe("the multi-value picker", () => {
  it("draws a group's cover and muted lines inside the shipped row", () => {
    const container = mount([
      {
        id: "g1",
        name: "Group One",
        image: "/group/1/image",
        details: ["Studio A", "2024-01-02"],
      },
    ]);
    const row = container.querySelector(".shipped-option");
    expect(row).not.toBeNull();
    const image = row?.querySelector(".group-select-image");
    expect(image?.getAttribute("src")).toBe("/group/1/image");
    expect(row?.querySelector(".group-select-title")?.textContent).toBe(
      "Group One"
    );
    const subs = [...(row?.querySelectorAll(".group-select-date") ?? [])].map(
      (node) => node.textContent
    );
    expect(subs).toEqual(["Studio A", "2024-01-02"]);
  });

  it("leaves a plain option's row alone", () => {
    const container = mount([{ id: "t1", name: "Tag One" }]);
    expect(container.querySelector(".group-select-option")).toBeNull();
    expect(container.textContent).toContain("Tag One");
  });

  it("keeps the picked chips as plain names", () => {
    let container: HTMLElement = document.createElement("div");
    act(() => {
      container = renderTree(
        React.createElement(MultiSelect, {
          options: [{ id: "g1", name: "Group One", image: "/group/1/image" }],
          value: ["g1"],
          onChange: () => undefined,
        })
      ).container;
    });
    const chip = container.querySelector(".chip");
    expect(chip?.textContent).toBe("Group One");
    expect(chip?.querySelector("img")).toBeNull();
  });

  it("renders the menu in the dialog, fixed, when it is given a target", () => {
    const host = document.createElement("div");
    act(() => {
      renderTree(
        React.createElement(MultiSelect, {
          options: [{ id: "a", name: "A" }],
          value: [],
          onChange: () => undefined,
          portalTarget: host,
        })
      );
    });
    expect(lastProps.menuPortalTarget).toBe(host);
    expect(lastProps.menuPosition).toBe("fixed");
  });

  it("falls back to the body, absolutely, without a target", () => {
    act(() => {
      renderTree(
        React.createElement(MultiSelect, {
          options: [{ id: "a", name: "A" }],
          value: [],
          onChange: () => undefined,
        })
      );
    });
    expect(lastProps.menuPortalTarget).toBe(document.body);
    expect(lastProps.menuPosition).toBe("absolute");
  });
});
