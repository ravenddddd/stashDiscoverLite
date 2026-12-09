// @vitest-environment jsdom
/**
 * The plugin's status criterion is a native multi-value option criterion.
 *
 * The dialog's editor, the chip wording and the backend request all come from
 * that shape, so these pin the parts another change could quietly break: the
 * value list, the EQUALS modifier that keeps the chip's word "is", the
 * encoder/decoder pair, and the request the backend reads.
 */
import { describe, expect, it } from "vitest";
import { StatusCriterionOption } from "@/features/filter/state/model";
import type { MultiStringCriterion } from "@/native/models/list-filter/criteria/criterion";
import { CriterionModifier } from "@/native/models/list-filter/types";

/** Stash's own formatter, enough to see which words reach the chip. */
const intl = {
  formatMessage: (
    descriptor: { id: string },
    values?: Record<string, unknown>
  ) => (values ? Object.values(values).join(" ") : descriptor.id),
} as never;

describe("the status criterion", () => {
  it("is the native multi-value criterion with the two states", () => {
    const criterion =
      StatusCriterionOption.makeCriterion() as MultiStringCriterion;
    expect(criterion.modifier).toBe(CriterionModifier.Equals);
    expect(criterion.modifierCriterionOption().options).toEqual([
      "subscribed",
      "ignored",
    ]);
  });

  it("encodes the values, and the request keeps the same shape", () => {
    const criterion =
      StatusCriterionOption.makeCriterion() as MultiStringCriterion;
    criterion.value = ["ignored"];

    expect(criterion.toQueryParams()).toEqual({
      type: "status",
      modifier: CriterionModifier.Equals,
      value: ["ignored"],
    });

    const input: Record<string, unknown> = {};
    criterion.applyToCriterionInput(input);
    expect(input).toEqual({
      status: { value: ["ignored"], modifier: CriterionModifier.Equals },
    });
  });

  it("decodes the value list a new URL carries", () => {
    const criterion =
      StatusCriterionOption.makeCriterion() as MultiStringCriterion;
    criterion.fromDecodedParams({
      modifier: CriterionModifier.Equals,
      value: ["subscribed"],
    });
    expect(criterion.value).toEqual(["subscribed"]);
  });

  it("words the chip with Stash's modifier and the plugin's value names", () => {
    const criterion =
      StatusCriterionOption.makeCriterion() as MultiStringCriterion;
    criterion.value = ["ignored"];

    const label = criterion.getLabel(intl);
    expect(label).toContain("criterion_modifier.equals");
    expect(label).toContain("Ignore");
  });
});
