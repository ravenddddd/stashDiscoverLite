/**
 * What a scene list has to supply so the shared filter can run on it.
 *
 * The filter itself — model, dialog, chips, sidebar — is one implementation
 * for every surface. What genuinely differs is where the page keeps its
 * criteria and how it re-reads after they change, and that is all a surface
 * implements here: two stores and one reload.
 *
 * The three helpers below are the shared half of that contract: the address
 * encoding, the model built from a page, and the one rule that a criterion
 * makes a list read stored rows.
 */
import { ListFilterModel } from "@/native/filter/filter";

export interface SceneFilterHost {
  /** The source whose stored entities the pickers offer. */
  endpoint: string;
  /** The page's criteria, as a model. Rebuilt per render; it is cheap. */
  filter: ListFilterModel;
  /** Rows the list holds now, for the sidebar's "show results". */
  total: number;
  /** Write the model back to the page: state, address, and a re-read. */
  apply(next: ListFilterModel): void;
  /** Which view's sidebar state to remember; optional. */
  view?: string;
  /**
   * The list's own filters (the entity it is scoped to, missing-only, the
   * released window), so a picker offers the entities of the rows on screen.
   */
  scope?: Record<string, unknown>;
}

/** Every `c=` value in an address, as the model decodes them. */
export function criteriaFromSearch(search: string): string[] {
  try {
    return new URLSearchParams(search || "").getAll("c");
  } catch {
    return [];
  }
}

/** `url` with one `c` parameter per criterion, or none at all. */
export function withCriteriaParams(
  url: string,
  criteria: readonly string[]
): string {
  const parsed = new URL(url || "/", "http://page");
  parsed.searchParams.delete("c");
  for (const value of criteria) parsed.searchParams.append("c", value);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** The model a page's own state describes. */
export function filterFromPage(page: {
  criteria?: readonly string[];
  search?: string;
  perPage?: number;
  sort?: string;
}): ListFilterModel {
  const model = new ListFilterModel();
  model.configureCriteria(page.criteria ?? []);
  model.searchTerm = page.search ?? "";
  if (page.perPage) model.itemsPerPage = page.perPage;
  if (page.sort) model.sortBy = page.sort;
  return model;
}

/** The parts of a page's state the model owns once the dialog is applied. */
export function filterToPage(model: ListFilterModel): {
  criteria: string[];
  search: string;
  perPage: number;
} {
  return {
    criteria: model.criteriaQueryParams(),
    search: model.searchTerm,
    perPage: model.itemsPerPage,
  };
}

/**
 * Whether a filter costs a source walk.
 *
 * A criterion is a local filter over stored rows: the source fills a page
 * without knowing about it, so filtering a source page afterwards would
 * answer a slice of the wrong page. The reads follow the same rule, and the
 * toolbar's cache switch says so.
 */
export function filterNeedsCache(model: {
  criteria: readonly unknown[];
}): boolean {
  return model.criteria.length > 0;
}
