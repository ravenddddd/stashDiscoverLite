/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/filter.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: one mode (scenes) instead of eight, so `mode`, the saved
 * filter, the display mode and the zoom index are gone. The URL carries the
 * criteria as plain JSON in repeated `c` parameters — Stash swaps braces for
 * parentheses to keep its own URLs readable, which is a shared-link
 * convenience this plugin does not need; `URLSearchParams` does the encoding
 * on both sides instead. Only the criteria and the search term live here:
 * the page number, page size and sort belong to each surface's own state and
 * address, so the model cannot become a second source of truth for them.
 * Both `criteriaQueryParams` and `makeFilter` drop criteria that are not
 * `isValid()` — an empty value would otherwise be sent as a filter.
 */
import type { CriterionOption } from "./criteria/criterion";
import { Criterion, UnsupportedCriterionOption } from "./criteria/criterion";
import { ListFilterOptions } from "./filter-options";
import { SceneListFilterOptions } from "./scenes";
import type { CriterionType } from "./types";

export class ListFilterModel {
  public readonly options: ListFilterOptions;
  public searchTerm: string = "";
  public criteria: Criterion[] = [];

  public constructor(options?: ListFilterOptions) {
    this.options = options ?? SceneListFilterOptions;
  }

  public clone() {
    const ret = new ListFilterModel(this.options);
    Object.assign(ret, this);
    ret.criteria = this.criteria.map((c) => c.clone());
    return ret;
  }

  /** The number of filters applied (the search term is not one of them). */
  public count() {
    return this.criteria.length;
  }

  public criteriaFor(type: CriterionType) {
    return this.criteria.filter((c) => c.criterionOption.type === type);
  }

  private criterionOption(type: CriterionType): CriterionOption | undefined {
    return this.options.criterionOptions.find((o) => o.type === type);
  }

  public makeCriterion(type: CriterionType) {
    const option = this.criterionOption(type);
    if (!option) return new UnsupportedCriterionOption(type).makeCriterion();
    return option.makeCriterion();
  }

  /** Rebuilds the criteria from repeated `c` parameters. */
  public configureCriteria(values: readonly string[]) {
    this.criteria = [];
    for (const value of values) {
      try {
        const parsed = JSON.parse(value) as { type: string };
        const criterion = this.makeCriterion(parsed.type as CriterionType);
        criterion.fromDecodedParams(parsed);
        this.criteria.push(criterion);
      } catch (error) {
        // A malformed entry names a filter the reader cannot have meant; the
        // rest of the address still applies.
        console.warn("[SDL] ignored an unreadable filter criterion:", error);
      }
    }
  }

  /** The `c` parameters this model encodes to, one per criterion. */
  public criteriaQueryParams(): string[] {
    return this.criteria
      .filter((c) => c.isValid())
      .map((c) => JSON.stringify(c.toQueryParams()));
  }

  /** The criteria as the backend reads them: `{ type: { value, modifier } }`. */
  public makeFilter() {
    const output: Record<string, unknown> = {};
    for (const c of this.criteria) {
      if (!c.isValid()) continue;
      c.applyToCriterionInput(output);
    }
    return output;
  }

  public clearCriteria(clearSearchTerm = false) {
    const ret = this.clone();
    if (clearSearchTerm) ret.searchTerm = "";
    ret.criteria = [];
    return ret;
  }

  private setCriteria(criteria: Criterion[]) {
    const ret = this.clone();
    ret.criteria = criteria;
    return ret;
  }

  public replaceCriteria(type: CriterionType, newCriteria: Criterion[]) {
    return this.setCriteria([
      ...this.criteria.filter((c) => c.criterionOption.type !== type),
      ...newCriteria,
    ]);
  }

  public removeCriterion(type: CriterionType) {
    const ret = this.clone();
    const c = ret.criteria.find((cc) => cc.criterionOption.type === type);
    if (!c) return ret;
    ret.criteria = ret.criteria.filter((cc) => cc.getId() !== c.getId());
    return ret;
  }

  public setSearchTerm(term: string) {
    const ret = this.clone();
    ret.searchTerm = term;
    return ret;
  }
}
