/**
 * The scene surface's model: the ported Stash option table and its lookup.
 *
 * The criteria themselves are the port in `native/filter`, so this file is
 * the surface's public face over them rather than a second model. Keeping it
 * here gives the scenes surface the same shape as the performers one —
 * model, sidebar, hook — and a place for a scene-only criterion to land.
 */
import type { CriterionOption } from "@/native/filter/criterion";
import type { ListFilterModel } from "@/native/filter/filter";

export { FilmListFilterOptions } from "@/native/filter/scene-options";

/** The sidebar's option objects, from the model's own list. */
export function sceneFilterOptions(filter: ListFilterModel): {
  performers: CriterionOption;
  studios: CriterionOption;
  tags: CriterionOption;
  duration: CriterionOption;
} {
  const find = (type: string): CriterionOption => {
    const option = filter.options.criterionOptions.find(
      (candidate) => candidate.type === type
    );
    if (!option) throw new Error(`no criterion option for ${type}`);
    return option;
  };
  return {
    performers: find("performers"),
    studios: find("studios"),
    tags: find("tags"),
    duration: find("duration"),
  };
}
