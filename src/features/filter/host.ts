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
  /**
   * The list's own filters (the entity it is scoped to, missing-only, the
   * released window), so a picker offers the entities of the rows on screen.
   */
  scope?: Record<string, unknown>;
}

/**
 * Every `c=` value in an address, as the model decodes them.
 *
 * A bare `c=` (an empty value) is the marker a cleared list writes. The
 * address then says "the reader cleared this list", so the read must not
 * seed the saved defaults back, while the model decodes it to no criterion
 * and the toolbar shows no chip. An address without any `c=` is a list that
 * was never filtered, and the settings answer for it.
 */
export function criteriaFromSearch(search: string): string[] {
  try {
    return new URLSearchParams(search || "").getAll("c");
  } catch {
    return [];
  }
}

/** Whether the criteria are the cleared marker (a bare `c=`). */
export function criteriaCleared(criteria: readonly string[]): boolean {
  return criteria.length === 1 && criteria[0] === "";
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
export function filterFromPage(
  page: {
    criteria?: readonly string[];
    search?: string;
  },
  options?: import("@/native/filter/filter-options").ListFilterOptions
): ListFilterModel {
  const model = options ? new ListFilterModel(options) : new ListFilterModel();
  // The bare `c=` marker is not a criterion; the model must not warn about
  // it on every read of a cleared list.
  model.configureCriteria((page.criteria ?? []).filter((value) => value));
  model.searchTerm = page.search ?? "";
  return model;
}

/** The parts of a page's state the model owns once the dialog is applied. */
export function filterToPage(model: ListFilterModel): {
  criteria: string[];
  search: string;
} {
  return {
    criteria: model.criteriaQueryParams(),
    search: model.searchTerm,
  };
}

/**
 * The values a multi-value criterion holds, or undefined when the model has
 * no criterion of that type (both ends of the release window, "any" state).
 */
export function criteriaValuesOf(
  model: ListFilterModel,
  type: string
): string[] | undefined {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === type
  ) as { value?: string[] } | undefined;
  if (!criterion) return undefined;
  return Array.isArray(criterion.value) ? criterion.value : [];
}

/**
 * Whether a filter costs a source walk.
 *
 * A criterion is a local filter over stored rows: the source fills a page
 * without knowing about it, so filtering a source page afterwards would
 * answer a slice of the wrong page. The reads follow the same rule, and the
 * toolbar's cache switch says so.
 *
 * The release window and the scene state are the exception: every list has
 * them, the server answers both while it fills a page, and treating them as
 * a reason for a stored-only read would make every Discover scenes list
 * cache-only.
 */
const LIST_OWN_TYPES = new Set(["released", "scene_state", "cache"]);

function criterionType(entry: unknown): string {
  if (typeof entry === "string") {
    try {
      const parsed = JSON.parse(entry) as { type?: unknown };
      return String(parsed?.type ?? "");
    } catch {
      return "";
    }
  }
  return String((entry as { type?: unknown } | null)?.type ?? "");
}

/** A criterion's values, from the model object or its address encoding. */
function criterionValues(entry: unknown): unknown {
  if (typeof entry === "string") {
    try {
      return (JSON.parse(entry) as { value?: unknown }).value;
    } catch {
      return undefined;
    }
  }
  return (entry as { value?: unknown } | null)?.value;
}

export function filterNeedsCache(model: {
  criteria: readonly unknown[];
}): boolean {
  return model.criteria.some((entry) => {
    // The bare `c=` marker is not a criterion (it says the list was
    // cleared), so it must not make the list a stored-rows read.
    if (entry === "") return false;
    const type = criterionType(entry);
    // "Missing only" is still answered while the server fills a source page;
    // asking for owned rows is not, so that half reads the store.
    if (type === "library") {
      const values = criterionValues(entry);
      return !(
        Array.isArray(values) &&
        values.length === 1 &&
        values[0] === "missing"
      );
    }
    return !LIST_OWN_TYPES.has(type);
  });
}
