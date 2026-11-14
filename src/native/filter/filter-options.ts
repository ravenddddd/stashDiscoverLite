/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/filter-options.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: no sort-by or display-mode lists. The plugin's toolbar owns
 * the sort (config/sort) and the lists are grid-only, so the only list the
 * dialog reads is the criterion one.
 */
import type { CriterionOption } from "./criterion";

export class ListFilterOptions {
  public readonly defaultSortBy: string = "";
  public readonly criterionOptions: CriterionOption[] = [];

  constructor(defaultSortBy: string, criterionOptions: CriterionOption[]) {
    this.defaultSortBy = defaultSortBy;
    this.criterionOptions = criterionOptions;
  }
}
