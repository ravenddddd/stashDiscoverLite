// @vitest-environment jsdom
/**
 * The number field commits a number the reader can see; an empty or
 * unreadable box is not zero.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { NumberInput } from "@/features/settings/fields/number-input";

beforeEach(() => {
  installReactDom();
});

afterEach(cleanup);

function field(
  value: string,
  onApply: (next: number) => void
): HTMLInputElement {
  const container = renderTree(
    React.createElement(NumberInput, { value, onApply })
  ).container;
  return container.querySelector("input") as HTMLInputElement;
}

describe("NumberInput", () => {
  it("does not write an empty box as zero", () => {
    const onApply = vi.fn();
    const input = field("16", onApply);

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);

    expect(onApply).not.toHaveBeenCalled();
    expect(input.value).toBe("16");
  });

  it("does not write unreadable text as zero", () => {
    const onApply = vi.fn();
    const input = field("16", onApply);

    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.blur(input);

    expect(onApply).not.toHaveBeenCalled();
    expect(input.value).toBe("16");
  });

  it("commits a number it can read", () => {
    const onApply = vi.fn();
    const input = field("16", onApply);

    fireEvent.change(input, { target: { value: "24" } });
    fireEvent.blur(input);

    expect(onApply).toHaveBeenCalledWith(24);
  });
});
