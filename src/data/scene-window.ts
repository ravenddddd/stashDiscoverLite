/**
 * One entity's works, as a page read.
 *
 * The stored source: a page of the catalog's rows for the entity and the
 * window it answered. The Discover entity pages and (later) the cached tab
 * share it; the injected tab's stream source is a different implementation of
 * the same `read(page)` contract.
 */
import {
  loadCoStarsPage,
  loadEntityWorksPage,
  loadStoredWorksPage,
  type EntityWorksPage,
} from "./entity-works";
import type { StashBox } from "./source-rows";

/** What every scene source needs to answer one page. */
export interface SceneWindowBase {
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
}

export interface SceneWindowHost extends SceneWindowBase {
  /** Read the performer's missing scenes shared with a followed performer. */
  coStarred?: boolean;
  /** The subscription window's cutoff (the works read only). */
  since?: string | null;
}

/** Per-call flags a source may honour; the stored source ignores them. */
export interface SceneWindowRead {
  /** Answer from the rows on hand, without making the store fresh. */
  quick?: boolean;
}

/**
 * One page of a list; the sources answer the rows and their window. A source
 * may answer a richer page than the entity ones (a feed carries its own
 * confirmation time), so the page type is the caller's.
 */
export interface SceneWindowSource<Page = EntityWorksPage> {
  read(page: number, options?: SceneWindowRead): Promise<Page>;
}

/**
 * The stored source: the works read or the co-star read, chosen by the host.
 *
 * The co-star read is the source's own pair count named by one id and is not
 * filtered by the subscription `since`; the works read takes the entity's
 * whole id union and the window.
 */
export function storedSceneWindow(host: SceneWindowHost): SceneWindowSource {
  return {
    read(page: number): Promise<EntityWorksPage> {
      const ids = host.stashIds.filter(Boolean);
      const input = {
        box: host.box,
        entityType: host.entityType,
        stashIds: host.coStarred ? ids.slice(0, 1) : ids,
        offset: Math.max(0, (page - 1) * host.perPage),
        limit: host.perPage,
        sort: host.sort,
        direction: host.direction,
        seed: host.seed,
        q: host.q,
        criteria: host.criteria,
        includeOwned: host.includeOwned,
      };
      return host.coStarred
        ? loadCoStarsPage(input)
        : loadStoredWorksPage({ ...input, since: host.since ?? undefined });
    },
  };
}

/**
 * The stream source: one page of the source's list for the entity, walked and
 * stored on demand. This is the injected tab's read; `quick` is the first
 * paint that answers from what the store holds without refreshing it.
 */
export function streamSceneWindow(host: SceneWindowBase): SceneWindowSource {
  return {
    read(page: number, options?: SceneWindowRead): Promise<EntityWorksPage> {
      return loadEntityWorksPage({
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
        quick: options?.quick === true,
        includeOwned: host.includeOwned,
      });
    },
  };
}
