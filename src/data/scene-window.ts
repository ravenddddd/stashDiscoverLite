/**
 * One entity's works, as a page read.
 *
 * The stored source: a page of the catalog's rows for the entity and the
 * window it answered. The entity pages' cached tabs share it; the discover
 * tab beside them walks the source (`streamSceneWindow`), the injected tab's
 * read, under the same `read(page)` contract.
 */
import {
  loadCoStarsPage,
  loadStreamWorksPage,
  loadStoredWorksPage,
  loadTrendWorksPage,
  type EntityWorksPage,
} from "./entity-works";
import type { StashBox } from "./source-rows";

/** What every scene source needs to answer one page. */
export interface SceneWindowInput {
  box: StashBox;
  entityType: "performer" | "studio" | "tag";
  /** Every source id the entity is known by. */
  stashIds: string[];
  perPage: number;
  sort?: string;
  direction?: "asc" | "desc";
  seed?: number;
  q?: string;
  criteria?: Record<string, unknown>;
  includeOwned?: boolean;
  /** Stored source only: read the performer's co-starred missing scenes. */
  coStarred?: boolean;
  /** Stored source only: the subscription window's cutoff. */
  since?: string | null;
  /** The entity page's ranking tab: the stored trending rank, scoped. */
  trended?: boolean;
}

/** Per-call flags a source may honour; the stored source ignores them. */
interface SceneWindowOptions {
  /** Answer from the rows on hand, without making the store fresh. */
  quick?: boolean;
  /** Ask the source again rather than take a stored turn. */
  force?: boolean;
}

/**
 * One page of a list; the sources answer the rows and their window. A source
 * may answer a richer page than the entity ones (a feed carries its own
 * confirmation time), so the page type is the caller's.
 */
export interface SceneWindowSource<Page = EntityWorksPage> {
  read(page: number, options?: SceneWindowOptions): Promise<Page>;
}

/** The one page every source reads: the host's window and order. */
function pageInput(host: SceneWindowInput, page: number) {
  return {
    box: host.box,
    entityType: host.entityType,
    stashIds: host.stashIds.filter(Boolean),
    offset: Math.max(0, (page - 1) * host.perPage),
    limit: host.perPage,
    sort: host.sort,
    direction: host.direction,
    seed: host.seed,
    q: host.q,
    criteria: host.criteria,
    includeOwned: host.includeOwned,
  };
}

/**
 * The stored source: the works read or the co-star read, chosen by the host.
 *
 * The co-star read is the source's own pair count named by one id and is not
 * filtered by the subscription `since`; the works read takes the entity's
 * whole id union and the window.
 */
export function storedSceneWindow(host: SceneWindowInput): SceneWindowSource {
  return {
    read(page: number): Promise<EntityWorksPage> {
      const input = pageInput(host, page);
      return host.coStarred
        ? loadCoStarsPage({ ...input, stashIds: input.stashIds.slice(0, 1) })
        : loadStoredWorksPage({ ...input, since: host.since ?? undefined });
    },
  };
}

/**
 * The stream source: one page of the source's list for the entity, walked and
 * stored on demand. This is the injected tab's read; `quick` is the first
 * paint that answers from what the store holds without refreshing it.
 */
export function streamSceneWindow(host: SceneWindowInput): SceneWindowSource {
  return {
    read(page: number, options?: SceneWindowOptions): Promise<EntityWorksPage> {
      const input = {
        ...pageInput(host, page),
        quick: options?.quick === true,
      };
      return host.trended
        ? loadTrendWorksPage(input)
        : loadStreamWorksPage(input);
    },
  };
}
