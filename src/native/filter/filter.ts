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
 * on both sides instead. Search, sort and page size live in the model so the
 * dialog can edit them, but each surface writes them back to the parameters
 * it already owns when the dialog is applied.
 */
import type { CriterionOption } from "./criterion";
import { Criterion, UnsupportedCriterionOption } from "./criterion";
import { ListFilterOptions } from "./filter-options";
import { SceneListFilterOptions } from "./scene-options";
import type { CriterionType } from "./types";

export interface IDecodedParams {
  perPage?: number;
  sortby?: string;
  sortdir?: string;
  q?: string;
  p?: number;
  c?: string[];
}

const DEFAULT_PARAMS = {
  sortDirection: "asc" as const,
  currentPage: 1,
  itemsPerPage: 40,
};

export class ListFilterModel {
  public readonly options: ListFilterOptions;
  public searchTerm: string = "";
  public currentPage = DEFAULT_PARAMS.currentPage;
  public itemsPerPage = DEFAULT_PARAMS.itemsPerPage;
  public sortDirection: "asc" | "desc" = DEFAULT_PARAMS.sortDirection;
  public sortBy?: string;
  public criteria: Criterion[] = [];
  public randomSeed = -1;

  public constructor(options?: ListFilterOptions) {
    this.options = options ?? SceneListFilterOptions;
    this.sortBy = this.options.defaultSortBy;
    if (this.sortBy === "date") this.sortDirection = "desc";
  }

  public clone() {
    const ret = new ListFilterModel(this.options);
    Object.assign(ret, this);
    ret.criteria = this.criteria.map((c) => c.clone());
    return ret;
  }

  public empty() {
    return new ListFilterModel(this.options);
  }

  /** The number of filters applied (the search term is not one of them). */
  public count() {
    return this.criteria.length;
  }

  public criteriaFor(type: CriterionType) {
    return this.criteria.filter((c) => c.criterionOption.type === type);
  }

  public criterionOption(type: CriterionType): CriterionOption | undefined {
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

  public makeFindFilter() {
    return {
      q: this.searchTerm,
      page: this.currentPage,
      per_page: this.itemsPerPage,
      sort: this.getSortBy(),
      direction: this.sortDirection,
    };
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

  private setRandomSeed() {
    if (this.sortBy === "random") {
      if (this.randomSeed === -1) {
        this.randomSeed = Math.floor(Math.random() * 10 ** 8);
      }
    } else {
      this.randomSeed = -1;
    }
  }

  private getSortBy(): string | undefined {
    this.setRandomSeed();
    if (this.sortBy === "random") return `random_${this.randomSeed}`;
    return this.sortBy;
  }

  public clearCriteria(clearSearchTerm = false) {
    const ret = this.clone();
    if (clearSearchTerm) ret.searchTerm = "";
    ret.criteria = [];
    ret.currentPage = 1;
    return ret;
  }

  public setCriteria(criteria: Criterion[]) {
    const ret = this.clone();
    ret.criteria = criteria;
    ret.currentPage = 1;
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
    ret.currentPage = 1;
    return ret;
  }

  public setSearchTerm(term: string) {
    const ret = this.clone();
    ret.searchTerm = term;
    ret.currentPage = 1;
    return ret;
  }

  public setPageSize(pageSize: number) {
    const ret = this.clone();
    ret.itemsPerPage = pageSize;
    ret.currentPage = 1;
    return ret;
  }

  public setSortBy(sortBy: string | undefined) {
    const ret = this.clone();
    ret.sortBy = sortBy;
    ret.currentPage = 1;
    return ret;
  }

  public toggleSortDirection() {
    const ret = this.clone();
    ret.sortDirection = ret.sortDirection === "asc" ? "desc" : "asc";
    ret.currentPage = 1;
    return ret;
  }

  public reshuffleRandomSort() {
    const ret = this.clone();
    ret.currentPage = 1;
    ret.randomSeed = -1;
    return ret;
  }

  public changePage(page: number) {
    const ret = this.clone();
    ret.currentPage = page;
    return ret;
  }
}
