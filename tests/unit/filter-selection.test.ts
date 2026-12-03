/**
 * Taking one entry out of a criterion.
 *
 * The sidebar used to drop the whole criterion when a reader unselected one
 * of several entities — the reported bug, and the kind that hides in a port
 * because the model underneath is correct. The rule lives in one function so
 * it can be pinned without a browser.
 */
import { describe, expect, it } from "vitest";
import { ListFilterModel } from "@/native/filter/filter";
import type { ObjectsCriterion } from "@/native/filter/criterion";
import { CriterionModifier } from "@/native/filter/types";
import { withoutSelection } from "@/features/filter/selection";

function criterionWith(
  ids: string[],
  excluded: string[] = []
): ObjectsCriterion {
  const filter = new ListFilterModel();
  const criterion = filter.makeCriterion("performers") as ObjectsCriterion;
  criterion.value = {
    items: ids.map((id) => ({ id, label: id.toUpperCase() })),
    excluded: excluded.map((id) => ({ id, label: id.toUpperCase() })),
  };
  return criterion;
}

describe("unselecting one entity", () => {
  it("removes only that entry and keeps the others", () => {
    const next = withoutSelection(criterionWith(["a", "b"]), "a", false);
    expect(next.value.items.map((entry) => entry.id)).toEqual(["b"]);
    expect(next.isValid()).toBe(true);
  });

  it("takes an excluded entry out of the excluded list", () => {
    const next = withoutSelection(criterionWith(["a"], ["b"]), "b", true);
    expect(next.value.items.map((entry) => entry.id)).toEqual(["a"]);
    expect(next.value.excluded).toEqual([]);
    expect(next.isValid()).toBe(true);
  });

  it("leaves an entry alone when it is in the other list", () => {
    const next = withoutSelection(criterionWith(["a"], ["b"]), "b", false);
    expect(next.value.items.map((entry) => entry.id)).toEqual(["a"]);
    expect(next.value.excluded.map((entry) => entry.id)).toEqual(["b"]);
  });

  it("becomes invalid only when nothing is left in it", () => {
    const next = withoutSelection(criterionWith(["a"]), "a", false);
    expect(next.value.items).toEqual([]);
    // The caller removes the criterion on this, as native does.
    expect(next.isValid()).toBe(false);
  });

  it("stays valid for a presence criterion, which holds no entries", () => {
    const criterion = criterionWith([]);
    criterion.modifier = CriterionModifier.IsNull;
    expect(criterion.isValid()).toBe(true);
    expect(withoutSelection(criterion, "a", false).isValid()).toBe(true);
  });

  it("does not mutate the criterion it was given", () => {
    const original = criterionWith(["a", "b"]);
    withoutSelection(original, "a", false);
    expect(original.value.items.map((entry) => entry.id)).toEqual(["a", "b"]);
  });
});
