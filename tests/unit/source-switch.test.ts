// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SourceSwitch } from "@/ui/source/source-switch";

type ElementLike = { props?: Record<string, unknown> } | null | undefined;

/**
 * The component's own tree. It holds no state, so calling it directly keeps
 * the assertion about what it renders out of the host's Bootstrap stubs.
 */
function tree(
  options: Array<{ endpoint: string; name: string }>,
  value: string
): ElementLike {
  return SourceSwitch({
    id: "sdl-test-source",
    options,
    value,
    onPick: () => undefined,
  }) as ElementLike;
}

describe("the source switch", () => {
  it("stays up to name a single source", () => {
    const element = tree([{ endpoint: "e1", name: "Box One" }], "e1");
    expect(element).not.toBeNull();

    const children = element?.props?.children as ElementLike[];
    // The toggle rides inside the tooltip wrapper, so the label is two
    // elements down: Tip → DropdownToggle → span.
    const tip = children[0];
    const toggle = tip?.props?.children as ElementLike;
    const label = toggle?.props?.children as ElementLike;
    expect(label?.props?.children).toBe("Box One");
  });

  it("offers every option in the menu, the settings' order kept", () => {
    const element = tree(
      [
        { endpoint: "e1", name: "Box One" },
        { endpoint: "e2", name: "Box Two" },
      ],
      "e1"
    );

    const children = element?.props?.children as ElementLike[];
    const menu = children[1];
    const items = menu?.props?.children as ElementLike[];
    expect(items.map((item) => item?.props?.children)).toEqual([
      "Box One",
      "Box Two",
    ]);
  });

  it("renders nothing without a source", () => {
    expect(tree([], "")).toBeNull();
  });
});
