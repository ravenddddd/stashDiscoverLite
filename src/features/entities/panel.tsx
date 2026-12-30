/**
 * The shared body of the three entity pages.
 *
 * A performer, a studio and a tag page are the same page: a native detail
 * header, then the same tabs — the subscription window ("recent"), everything
 * the catalog holds ("scenes"), the performer's co-stars, and the source walk
 * ("discover") — and the same scene list under each. Only the header and the
 * profile lookup belong to the kind; everything below them is here, so the
 * released/scene filters, the works read and the tab wiring are written once.
 */
import { DEFAULT_ENTITY_TAB, type EntityTab } from "@/config/entity-tabs";
import { HOT_DESC, type SortChoice } from "@/config/sort";
import { useDecisionRepaint } from "@/stores/decision-repaint";
import { useSceneWindow } from "@/ui/scene-list/use-scene-window";
import type { EntityWorksPage } from "@/data/entity-works";
import { EntityWorksList } from "@/data/entity-works-list";
import {
  entityWorksSignature,
  type EntityWorksQuery,
} from "@/data/entity-works-query";
import { filterFromPage } from "@/features/filter/host";
import { readSceneCriteria } from "@/features/filter/scene-criteria";
import { usePageCriteriaSeeded } from "@/features/core/list-binding";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { seedEntityCriteriaModel } from "./criteria";
import {
  pluginSettingsSnapshot,
  readPluginSettings,
} from "@/config/plugin-settings";
import { sceneFilterValues } from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { boxNameForEndpoint } from "@/lib/box-name";
import { recentCutoffDate } from "@/lib/dates";
import { errText } from "@/lib/failure-text";
import type { StashIdLike } from "@/lib/stash-id";
import { formatNumber, t } from "@/lib/i18n";
import { pluginErrorMessage } from "@/api/plugin-op";
import { toast } from "@/ui/toast";
import { Badge, faSatelliteDish, Icon, Tab, Tabs } from "@/native/stash";
import { ListStatus } from "@/ui/scene-list/list-status";
import { ScanMenu } from "@/ui/scene-list/scan-menu";
import {
  scanSourceFull,
  scanSourceLatest,
  type ScanTarget,
} from "@/features/core/data/scan";
import type { StashID } from "@/native/components/Shared/StashIdPill";
import { React } from "@/ui/react";
import { pageActions } from "@/features/core/context";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import { resolveBase } from "@/features/core/data/base";
import {
  clampStreamPageSize,
  usePageSize,
  usePageStore,
} from "@/features/core/state";
import { EntitySourceSwitch } from "./source-switch";
import { FilterScenes } from "./scenes";

export type EntityKind = "performer" | "studio" | "tag";

/**
 * The source an entity page reads.
 *
 * A card's address names it up front; a hand-typed address that does not
 * resolves the rule every dataset applies (`resolveBase`): the list's page
 * layer, the browser's pick, then the settings' order. `ready` is false until
 * one of them answers, so a caller holds the page rather than looking the
 * entity up on an empty endpoint.
 */
export function useEntityEndpoint(direct: string | null): {
  endpoint: string;
  ready: boolean;
} {
  const named = String(direct ?? "").trim();
  const [resolved, setResolved] = React.useState<{
    endpoint: string;
    ready: boolean;
  } | null>(null);
  React.useEffect(() => {
    if (named) {
      setResolved(null);
      return;
    }
    let live = true;
    setResolved(null);
    // `resolveBase` throws synchronously when the datasets are not wired;
    // the chain keeps that a rejection like any other.
    Promise.resolve()
      .then(() => resolveBase())
      .then((base) => {
        if (live) setResolved({ endpoint: base.source.endpoint, ready: true });
      })
      .catch(() => {
        if (live) setResolved({ endpoint: "", ready: true });
      });
    return () => {
      live = false;
    };
  }, [named]);
  if (named) return { endpoint: named, ready: true };
  return resolved ?? { endpoint: "", ready: false };
}

/**
 * The subscription window's cutoff, from the same setting the feed read uses.
 *
 * Computed rather than read from the `subscribed` dataset: the entity pages
 * no longer load the feed, and the window is a setting, not the feed's fact.
 */
function subscriptionSince(): string | null | undefined {
  const yml = pluginSettingsSnapshot();
  if (!yml) return undefined;
  const days = Number(yml.recentDays);
  return recentCutoffDate(Number.isFinite(days) && days > 0 ? days : 30);
}

/**
 * The two filters the pages read, and whether the settings that answer for
 * them have landed. Both are criteria: an address that names them answers
 * directly, and only an address without them falls back to the browser's pick
 * and the setting (config/list-preferences). The seed
 * runs here, once the settings are in, so the address carries them too.
 */
export interface PanelFilters {
  includeUpcoming: boolean;
  /** Null means the list applies no state filter. */
  sceneState: SceneStateFilter | null;
  includeOwned: boolean;
  ready: boolean;
}

export function usePanelFilters(): PanelFilters {
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [ready, setReady] = React.useState(false);

  const mounted = useMountedRef();
  React.useEffect(() => {
    readPluginSettings()
      .then((value) => {
        if (mounted.current) setSettings(value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!mounted.current) return;
        // The window and the state are criteria on this page; seed an address
        // that names none before the first works read, so the list and its
        // address agree from the start.
        pageActions().seedSceneCriteria?.();
        setReady(true);
      });
  }, []);

  // The criteria answer once the page has seeded them. An absent window is
  // both ends once criteria exist; before that the browser's pick and the
  // setting answer, the way the scenes lists open.
  const criteria = usePageStore((state) => state.query.criteria);
  const seeded = usePageCriteriaSeeded();
  const model = filterFromPage({ criteria }, FilmListFilterOptions);
  const defaults = sceneFilterValues(settings);
  const read = readSceneCriteria(model, defaults, seeded);
  // The entity page's toolbar owns the window and the state; the cache scope
  // is not its control (these lists are local reads).
  return {
    includeUpcoming: read.includeUpcoming,
    sceneState: read.sceneState,
    includeOwned: read.includeOwned,
    ready,
  };
}

/** One page of an entity's works, read on the store and re-read per page. */
export interface EntityWorksRead {
  /** The page the read answered; null while the first one runs. */
  page: EntityWorksPage | null;
  /** Why the read failed, in words; null otherwise. */
  error: string | null;
  /** Whether a read is in flight. */
  loading: boolean;
  /** A background re-read is behind the rows on screen (the quick paint). */
  refreshing: boolean;
  /** That re-read failed; the rows stand and the surface offers a retry. */
  refreshFailed: boolean;
  /** Move the list to a page; the machine writes the number and queues it. */
  goTo(page: number): Promise<void>;
  /** Re-read page 1 now (a scan added rows at the head). */
  reload(): Promise<void>;
  /** The page size this read asked for, clamped for stream reads. */
  perPage: number;
}

/**
 * A counter bumped when the rows a page holds in component state go stale.
 *
 * The dataset lists reload through the page's own listener; the entity pages
 * read their works once per filter, so a hide — one that takes the scene
 * out of "missing" — has to re-run that read. The tab pages repaint from
 * their in-hand rows; this is the same signal for the React lists.
 */
function useCatalogRevision(): number {
  return useDecisionRepaint((state) => state.revision);
}

/** The box ids one local record carries on this source, deduplicated. */
function stashIdsOn(
  links: ReadonlyArray<StashIdLike> | null | undefined,
  endpoint: string
): string[] {
  const wanted = endpoint.trim().toLowerCase();
  const ids = new Set<string>();
  for (const link of links ?? []) {
    if (
      String(link?.endpoint ?? "")
        .trim()
        .toLowerCase() !== wanted
    )
      continue;
    const id = String(link?.stash_id ?? "").trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

/**
 * One page of an entity's works.
 *
 * The Discover entity pages are the cached view by default: the read never
 * walks the source (`loadStoredWorksPage`). The discover tab passes `stream`
 * and walks it the way the injected tab does, so a scene the library lacks
 * can be fetched rather than only read from the catalog. The tab on screen
 * follows the pager; the others stay on their first page, so a page turn
 * costs one read, not four.
 */
function useEntityWorks(input: {
  endpoint: string;
  entity: EntityKind;
  /** The entity's id on that source; empty when the address names none. */
  target: string;
  /**
   * Every box id the entity is known by on that source. A local record may
   * be linked to two source tags; the list is their union when the reader
   * has not said otherwise.
   */
  stashIds?: string[];
  includeUpcoming: boolean;
  sceneState: SceneStateFilter | null;
  /** Include rows the library already owns. */
  includeOwned: boolean;
  /** The settings have landed: the filters are final. */
  ready: boolean;
  /**
   * The tab is on screen: only it follows the pager and owns the address; sort
   * changes reach it, and a source-walking stream read also waits for it.
   */
  active?: boolean;
  /** The order an inactive read prefetches with; defaults to the page sort. */
  prefetchSort?: SortChoice;
  /** Read the performer's missing scenes shared with a followed performer. */
  coStarred?: boolean;
  /** The subscription window's cutoff, for the recent tab. */
  since?: string | null;
  /** Walk the source (the discover tab) instead of reading the store. */
  stream?: boolean;
  /** Read the stored trending rank narrowed to the entity (the hot tab). */
  trended?: boolean;
  /**
   * Whether this page has the read at all. A performer page keeps an idle
   * co-star read so the page's hooks stay unconditional; it never fires.
   */
  enabled?: boolean;
}): EntityWorksRead {
  const {
    endpoint,
    entity,
    target,
    includeUpcoming,
    sceneState,
    includeOwned,
    ready,
  } = input;
  // A reader's local entity carries every source link; without one (a deep
  // link the library never saw, or a profile still loading) the address's id
  // is the whole list.
  const stashIds =
    Array.isArray(input.stashIds) && input.stashIds.length
      ? input.stashIds
      : [target];
  const stashKey = stashIds.join(",");
  const coStarred = input.coStarred === true;
  const stream = input.stream === true;
  const trended = input.trended === true;
  const active = input.active !== false;
  const enabled = input.enabled !== false;
  const since = input.since ?? undefined;
  const revision = useCatalogRevision();
  // Only the tab on screen follows decision repaints. Remember the revision
  // it last saw so becoming active after a decision refreshes once, while
  // staying inactive never consumes the signal.
  const seenRevision = React.useRef(revision);
  if (active) seenRevision.current = revision;
  const requestedPerPage = usePageSize();
  const perPage =
    coStarred || stream || trended
      ? clampStreamPageSize(requestedPerPage)
      : requestedPerPage;
  const pageSortKey = usePageStore((state) => state.query.sortKey);
  const pageSortDir = usePageStore((state) => state.query.sortDir);
  const pageSortSeed =
    usePageStore((state) => state.query.sortSeed) || undefined;
  const pageSort: SortChoice = {
    key: pageSortKey,
    dir: pageSortDir,
    seed: pageSortSeed,
  };
  // Sort belongs to the tab on screen: an inactive tab keeps the order it
  // prefetched with until it is shown, so switching tabs (or Hot's ranking
  // sort) does not re-read every other tab.
  const heldSort = React.useRef<SortChoice>(
    active ? pageSort : (input.prefetchSort ?? pageSort)
  );
  if (active) heldSort.current = pageSort;
  const { key: sort, dir: direction, seed } = heldSort.current;
  const query = usePageStore((state) => state.query.search);
  const criteria = usePageStore((state) => state.query.criteria);
  // Subscribe to page moves; the host callback reads the live value below.
  usePageStore((state) => state.query.page);
  const seeded = usePageCriteriaSeeded();
  // The window and the state are criteria, like the dialog's own. An address
  // the seed has not reached yet answers with the toolbar values; once
  // criteria exist, an absent window is both ends.
  let model = filterFromPage({ criteria }, FilmListFilterOptions);
  if (!seeded) {
    model = seedEntityCriteriaModel(model, {
      released: includeUpcoming ? [] : ["released"],
      scene_state: sceneState ? [sceneState] : [],
      library: includeOwned ? [] : ["missing"],
    });
  }
  const readQuery: EntityWorksQuery = {
    box: { endpoint, name: boxNameForEndpoint(endpoint) },
    entityType: entity,
    // The co-stars read is the source's own pair count, named by one id;
    // the works lists are the local entity's whole filmography.
    stashIds: coStarred ? [target] : stashKey.split(",").filter(Boolean),
    perPage,
    coStarred,
    since,
    sort: sort || undefined,
    direction,
    seed,
    q: query || undefined,
    criteria: model.makeFilter(),
    includeOwned,
    stream,
    trended,
  };
  // The query and target identify the page; a decision repaint refreshes
  // behind the rows through `refreshToken` instead of changing it.
  const key = `${entityWorksSignature(readQuery)}|${target}`;
  // The read's inputs as they are now; the hook's host reads this ref at call
  // time, so the machine is created once per hook rather than per render.
  const current = {
    endpoint,
    entity,
    target,
    stashKey,
    coStarred,
    since,
    perPage,
    sort,
    direction,
    seed,
    query,
    includeOwned,
    includeUpcoming,
    sceneState,
    active,
    enabled,
    ready,
    stream,
    trended,
    key,
    readQuery,
  };
  const inputs = React.useRef(current);
  inputs.current = current;
  const isActive = (): boolean => inputs.current.active;
  const hasSource = (): boolean => {
    const c = inputs.current;
    return c.ready && Boolean(c.endpoint) && Boolean(c.target);
  };

  const { page, error, loading, goTo, list, refreshing, refreshFailed } =
    useSceneWindow<EntityWorksPage>({
      // A source-walking stream read waits until its tab is shown; the stored
      // reads and the shared trend ranking prefetch.
      ready: () =>
        hasSource() &&
        inputs.current.enabled &&
        (!inputs.current.stream || inputs.current.active),
      signature: () => inputs.current.key,
      createList: (machineHost) =>
        new EntityWorksList({
          ...machineHost,
          query: () => (hasSource() ? inputs.current.readQuery : null),
        }),
      // Only the tab on screen owns the shared page number and the address;
      // an inactive tab reads page 1 for when the reader opens it and never
      // writes the page back. The callback reads the live store because an
      // async read can settle before React commits the page selectors above.
      requestedPage: () =>
        isActive() ? Math.max(1, usePageStore.getState().query.page) : 1,
      setPage: (next) => {
        if (!isActive()) return;
        pageActions().setPage?.(next);
      },
      perPage: () => inputs.current.perPage,
      errorText: errText,
      // The discover tab paints the store first and reads the source behind it,
      // the way the injected tab does; the cached tabs read once.
      quickPaint: stream,
      refreshToken: seenRevision.current,
      refreshError: (failure) => {
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.general.refresh"),
            message: pluginErrorMessage(failure),
          }),
          { variant: "danger" }
        );
      },
    });
  const reload = React.useCallback(
    () => list.restart().then(() => undefined),
    [list]
  );
  return {
    page,
    error,
    loading,
    refreshing,
    refreshFailed,
    goTo,
    reload,
    perPage,
  };
}

/** The discover tab's read: the source walked, rather than the store. */
function useEntityDiscover(
  input: Omit<Parameters<typeof useEntityWorks>[0], "stream">
): EntityWorksRead {
  return useEntityWorks({ ...input, stream: true });
}

/**
 * The tab the address names, or the works tab.
 *
 * `tabs` is what the kind has (see `config/entity-tabs`): a performer's
 * address may say `costars` or `hot`, a studio's or a tag's may not.
 */
export function entityTabOf(
  value: unknown,
  tabs: readonly EntityTab[]
): EntityTab {
  const tab = String(value ?? "");
  return tabs.find((entry) => entry === tab) ?? DEFAULT_ENTITY_TAB;
}

/** The reads one entity page's tabs share. */
export interface EntityPageReads {
  works: EntityWorksRead;
  recent: EntityWorksRead;
  discover: EntityWorksRead;
  /** Where the discover tab's scan menu acts. */
  discoverTarget: ScanTarget;
  /** The performer's co-starred tab; absent when the kind has no one. */
  coStars?: EntityWorksRead;
  /** The performer's ranked tab; the other kinds have no ranking. */
  hot: EntityWorksRead;
}

/**
 * The reads behind an entity page's tabs, built in one place.
 *
 * The three pages differ in their header and profile lookup; the reads below
 * them ask the same questions of the same entity, so no page can forget the
 * `since`, the id union or the discover tab's target. The co-star read is
 * built on every page because hooks are unconditional; `enabled` keeps it
 * idle where the kind has no such tab. The hot read shares the global trend
 * stream and prefetches like the stored tabs. The discover read walks the
 * entity's filmography, so it waits until its tab is shown.
 */
export function useEntityPageReads(input: {
  kind: EntityKind;
  endpoint: string;
  /** The entity's id on that source; empty when the address names none. */
  target: string;
  /** The local record's source links (the list is their union here). */
  links?: ReadonlyArray<StashIdLike> | null;
  /** The tab on screen; only it follows the pager. */
  tab: EntityTab;
  filters: PanelFilters;
  /** The performer's co-stars tab. */
  coStars?: boolean;
  /** The performer's ranked tab. */
  hot?: boolean;
}): EntityPageReads {
  const since = subscriptionSince();
  const stashIds = stashIdsOn(input.links, input.endpoint);
  const base = {
    endpoint: input.endpoint,
    entity: input.kind,
    target: input.target,
    stashIds,
    includeUpcoming: input.filters.includeUpcoming,
    sceneState: input.filters.sceneState,
    includeOwned: input.filters.includeOwned,
    ready: input.filters.ready,
  };
  const works = useEntityWorks({ ...base, active: input.tab === "scenes" });
  const recent = useEntityWorks({
    ...base,
    active: input.tab === "recent",
    since,
  });
  const discover = useEntityDiscover({
    ...base,
    active: input.tab === "discover",
  });
  const coStars = useEntityWorks({
    ...base,
    active: input.tab === "costars",
    coStarred: true,
    enabled: input.coStars === true,
  });
  const hot = useEntityWorks({
    ...base,
    active: input.tab === "hot",
    prefetchSort: HOT_DESC,
    trended: true,
    enabled: input.hot === true,
  });
  return {
    works,
    recent,
    discover,
    hot,
    // The scan menu acts on the same ids the read walks; before the local
    // record's links land, the address's id is the whole list (the read's own
    // fallback), so the menu must not scan an empty one.
    discoverTarget: {
      endpoint: input.endpoint,
      entityType: input.kind,
      stashIds: stashIds.length ? stashIds : [input.target].filter(Boolean),
    },
    coStars: input.coStars === true ? coStars : undefined,
  };
}

/** The discover tab's scan menu: new releases now, or the whole filmography. */
export function DiscoverExtra(props: {
  target: ScanTarget;
  read: EntityWorksRead;
}): unknown {
  return (
    <ScanMenu
      onLatest={() => void scanSourceLatest(props.target, props.read.reload)}
      onFull={() => void scanSourceFull(props.target)}
    />
  );
}

/** The discover tab's status: the rows, the head's age, and a failed retry. */
export function DiscoverStatus(props: { read: EntityWorksRead }): unknown {
  const read = props.read;
  return (
    <ListStatus
      cached={read.page?.count ?? 0}
      confirmedAt={read.page?.fetchedAt || undefined}
      refreshing={read.refreshing || read.loading}
      failed={read.refreshFailed || !!read.error}
      onRetry={() => void read.reload()}
    />
  );
}

/**
 * One entity's profile: the library's record when there is one, the source's
 * otherwise, cached for a week on the server.
 *
 * A record that arrives after the page moved to another entity is dropped —
 * the page keeps its component when the address names a new id, and the old
 * header must not paint under the new one's spinner. A source-only record
 * carries no stash id of its own, so the address it was opened with becomes
 * the link the page and its source pill are keyed by.
 */
export function useEntityProfile<
  Profile extends { stashIds?: StashID[] },
>(input: {
  endpoint: string;
  wantedId: string | null;
  loadLocal(
    endpoint: string,
    id: string
  ): Promise<{ profile: Profile; localId: string } | null>;
  loadBox(endpoint: string, id: string): Promise<Profile | null>;
  /** The first paint, from the card that opened the page. */
  seed?: Profile;
  /** Bumped when the entity gains a local record (an import): re-resolve. */
  version?: number;
}): {
  profile: Profile | undefined;
  loading: boolean;
  sourceOnly: boolean;
  /** The local record's id, when the profile came from the library. */
  localId: string | null;
  /**
   * Both the library and the source answered without a record. A source that
   * could not be read is a rejection, not a missing entity.
   */
  missing: boolean;
} {
  const [profile, setProfile] = React.useState<Profile | undefined>(undefined);
  // The entity the states above describe; a render for a new target must not
  // read the previous one's profile (its stash ids would key the first read).
  const [forKey, setForKey] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  // True when the record came from the source: the name then carries the
  // cloud marker, as it does on the cards.
  const [sourceOnly, setSourceOnly] = React.useState(false);
  // The local record's id, which is what a custom field is written on.
  const [localId, setLocalId] = React.useState<string | null>(null);
  const [missing, setMissing] = React.useState(false);
  // The loaders are rebuilt on every render; the effect re-runs on the id.
  const loaders = React.useRef(input);
  loaders.current = input;
  const { endpoint, wantedId, version } = input;

  React.useEffect(() => {
    if (!endpoint || !wantedId) return;
    let live = true;
    setForKey(entityIdentity(endpoint, wantedId));
    setProfile(undefined);
    setSourceOnly(false);
    setLocalId(null);
    setMissing(false);
    setLoading(true);
    const done = () => {
      if (live) setLoading(false);
    };

    const load = loaders.current;
    load
      .loadLocal(endpoint, wantedId)
      .then((local) => {
        if (local) {
          if (live) setLocalId(local.localId);
          return local.profile;
        }
        if (!live) return null;
        return load.loadBox(endpoint, wantedId).then((box) => {
          if (live && box) setSourceOnly(true);
          return box;
        });
      })
      .then((next) => {
        if (!live) return;
        if (!next) {
          // Both answers were empty: the entity does not exist. A request
          // error is rejected and caught below, so it is not a missing one.
          setMissing(true);
          return;
        }
        if (!next.stashIds?.length) {
          next.stashIds = [
            {
              endpoint,
              stash_id: wantedId,
              name: boxNameForEndpoint(endpoint),
            },
          ];
        }
        setProfile(next);
      })
      .catch(() => undefined)
      .finally(done);

    return () => {
      live = false;
    };
  }, [endpoint, wantedId, version]);

  const current = entityIdentity(endpoint, wantedId ?? "");
  if (forKey !== current) {
    // The first paint for a new target is the card's, never the old record.
    return {
      profile: input.seed,
      loading: true,
      sourceOnly: false,
      localId: null,
      missing: false,
    };
  }
  return {
    profile: profile ?? input.seed,
    loading,
    sourceOnly,
    localId,
    missing,
  };
}

/** The page-level switch between the sources this entity is linked to. */
export function entitySourceSwitch(
  kind: EntityKind,
  links:
    | ReadonlyArray<{ endpoint?: string | null; stash_id?: string | null }>
    | null
    | undefined,
  endpoint: string
): unknown {
  return (
    <EntitySourceSwitch
      stashIds={links ?? []}
      value={endpoint}
      onPick={(candidate) =>
        pageActions().openEntitySource?.(
          kind,
          candidate.boxId,
          candidate.endpoint
        )
      }
    />
  );
}

/**
 * The tabbed works body every entity page renders.
 *
 * The three pages differ in their header and profile lookup; below them the
 * page is the same read twice (the subscription window and the whole list,
 * plus the performer's co-stars) behind the same tab bar. One component owns
 * that wiring so a page cannot forget a loading flag or a page turn.
 */
export function EntityWorksTabs(props: {
  id: string;
  /** Identifies the entity whose tab counts are shown, so a reload keeps them. */
  entityKey: string;
  activeTab: EntityTab;
  onSelect(tab: string | null): void;
  recentLabel: string;
  works: EntityWorksRead;
  recent: EntityWorksRead;
  /** The source-walking tab, on every entity page. */
  discover?: EntityWorksRead;
  /** The discover tab's toolbar slots (the scan menu and the list note). */
  discoverExtra?: unknown;
  discoverStatus?: unknown;
  /** The performer's co-starred tab; the other pages have no such tab. */
  coStars?: EntityWorksRead;
  /** The performer's ranked tab; the other pages have no such tab. */
  hot?: EntityWorksRead;
  sourceSwitch: unknown;
}): unknown {
  const pageTo = (which: EntityTab, next: number): Promise<void> => {
    const read =
      which === "recent"
        ? props.recent
        : which === "costars"
          ? props.coStars
          : which === "hot"
            ? props.hot
            : which === "discover"
              ? props.discover
              : props.works;
    return read ? read.goTo(next) : Promise.resolve();
  };
  const perPages: Record<EntityTab, number> = {
    recent: props.recent.perPage,
    scenes: props.works.perPage,
    discover: props.discover?.perPage ?? props.works.perPage,
    costars: props.coStars?.perPage ?? props.works.perPage,
    hot: props.hot?.perPage ?? props.works.perPage,
  };
  return (
    <EntitySceneTabs
      id={props.id}
      entityKey={props.entityKey}
      activeTab={props.activeTab}
      onSelect={props.onSelect}
      recentLabel={props.recentLabel}
      perPages={perPages}
      recent={props.recent.page}
      works={props.works.page}
      discover={props.discover?.page}
      discoverExtra={props.discoverExtra}
      discoverStatus={props.discoverStatus}
      coStars={props.coStars?.page}
      hot={props.hot?.page}
      hasDiscover={props.discover !== undefined}
      hasCoStars={props.coStars !== undefined}
      hasHot={props.hot !== undefined}
      recentLoading={props.recent.loading}
      worksLoading={props.works.loading}
      discoverLoading={props.discover?.loading}
      coStarsLoading={props.coStars?.loading}
      hotLoading={props.hot?.loading}
      recentError={props.recent.error}
      worksError={props.works.error}
      discoverError={props.discover?.error}
      coStarsError={props.coStars?.error}
      hotError={props.hot?.error}
      onPage={pageTo}
      sourceSwitch={props.sourceSwitch}
    />
  );
}

/** One entity's identity on a source, for keys that reset per entity. */
export function entityIdentity(endpoint: string, id: string): string {
  return `${endpoint}\u0000${id}`;
}

/**
 * A tab's count pill, keeping its last count while the same entity's read
 * reloads so it does not blink out and back.
 */
export function TabCount(props: {
  count: number | null;
  loading?: boolean;
  entityKey: string;
}): unknown {
  const last = React.useRef<{ key: string; count: number } | null>(null);
  const keyRef = React.useRef(props.entityKey);
  // A changed entity still carries the previous page until its effect clears
  // it: do not record that count under the new entity.
  const keyChanged = keyRef.current !== props.entityKey;
  if (keyChanged) keyRef.current = props.entityKey;
  if (props.count !== null && !keyChanged) {
    last.current = { key: props.entityKey, count: props.count };
  }
  const previous =
    props.loading === true && last.current?.key === props.entityKey
      ? last.current
      : null;
  const count = keyChanged ? null : (props.count ?? previous?.count ?? null);
  if (count === null) return null;
  return (
    <Badge
      className="left-spacing"
      pill
      variant="secondary"
      data-value={String(count)}
    >
      {formatNumber(count)}
    </Badge>
  );
}

/**
 * The tabs every entity page ends with.
 *
 * A pane is mounted only while it is shown (`mountOnEnter`/`unmountOnExit`),
 * so the card grid underneath lays itself out again whenever the reader comes
 * back to it. The title is Stash's `TabTitleCounter` shape — the label plus a
 * pill with the list's size.
 */
function EntitySceneTabs(props: {
  /** Stash's `Tabs` wants a unique id per page. */
  id: string;
  /** Identifies the entity whose tab counts are shown, so a reload keeps them. */
  entityKey: string;
  activeTab: EntityTab;
  onSelect(tab: string | null): void;
  /** The recent tab's label, e.g. `dp.studio.recent`. */
  recentLabel: string;
  /** The page size each read uses, clamped for the stream-backed tabs. */
  perPages: Record<EntityTab, number>;
  recent: EntityWorksPage | null;
  works: EntityWorksPage | null;
  discover?: EntityWorksPage | null;
  discoverExtra?: unknown;
  discoverStatus?: unknown;
  /**
   * Whether the page wired each optional read. The tab exists because the
   * read does, not because a page arrived: a failed read leaves the tab (and
   * its error) on screen instead of taking the tab away.
   */
  hasDiscover?: boolean;
  hasCoStars?: boolean;
  hasHot?: boolean;
  recentLoading?: boolean;
  worksLoading?: boolean;
  discoverLoading?: boolean;
  /**
   * The performer's co-starred scenes; omitted on studio and tag pages, whose
   * performers do not co-star in the same sense. `null` while the read runs.
   */
  coStars?: EntityWorksPage | null;
  coStarsLoading?: boolean;
  /** The performer's ranked tab; omitted on the other kinds. */
  hot?: EntityWorksPage | null;
  hotLoading?: boolean;
  recentError?: string | null;
  worksError?: string | null;
  discoverError?: string | null;
  coStarsError?: string | null;
  hotError?: string | null;
  /** The pager moved: write the page and read that tab's window. */
  onPage(which: EntityTab, next: number): void | Promise<void>;
  sourceSwitch: unknown;
}): unknown {
  const tabTitle = (
    label: unknown,
    page: EntityWorksPage | null,
    loading?: boolean
  ): unknown => (
    <>
      {label}
      <TabCount
        count={page?.count ?? null}
        loading={loading}
        entityKey={props.entityKey}
      />
    </>
  );

  // Both tabs are the same list; only the page and the label differ. The
  // read's state goes to the shared shell, which keeps the toolbar in place
  // and draws the loading or error panel in the list area.
  const list = (
    which: EntityTab,
    page: EntityWorksPage | null,
    error: string | null,
    loading = false,
    slots: { status?: unknown; extra?: unknown } = {}
  ): unknown => (
    <FilterScenes
      page={page}
      loading={loading}
      error={error}
      extra={slots.extra}
      status={slots.status}
      perPage={props.perPages[which]}
      // The tab's `?`: a reach that may not be the list's last row.
      hot={which === "hot"}
      approximate={
        which === "discover" && page
          ? page.window?.whole !== true ||
            (page.owned !== null && page.owned.ok === false)
          : false
      }
      onPage={(next) => props.onPage(which, next)}
      sourceSwitch={props.sourceSwitch}
    />
  );

  return (
    <Tabs
      id={props.id}
      className="sdl-entity-tabs"
      activeKey={props.activeTab}
      onSelect={props.onSelect}
      mountOnEnter
      unmountOnExit
    >
      <Tab
        eventKey="recent"
        title={tabTitle(props.recentLabel, props.recent, props.recentLoading)}
      >
        {list(
          "recent",
          props.recent,
          props.recentError ?? null,
          props.recentLoading === true
        )}
      </Tab>
      {props.hasCoStars ? (
        <Tab
          eventKey="costars"
          title={tabTitle(
            t("sdl.entities.tab.costars"),
            props.coStars ?? null,
            props.coStarsLoading
          )}
        >
          {list(
            "costars",
            props.coStars ?? null,
            props.coStarsError ?? null,
            props.coStarsLoading === true
          )}
        </Tab>
      ) : null}
      {props.hasHot ? (
        <Tab
          eventKey="hot"
          title={tabTitle(
            t("sdl.entities.tab.hot"),
            props.hot ?? null,
            props.hotLoading
          )}
        >
          {list(
            "hot",
            props.hot ?? null,
            props.hotError ?? null,
            props.hotLoading === true
          )}
        </Tab>
      ) : null}
      <Tab
        eventKey="scenes"
        title={tabTitle(
          t("sdl.entities.tab.cached"),
          props.works,
          props.worksLoading
        )}
      >
        {list(
          "scenes",
          props.works,
          props.worksError ?? null,
          props.worksLoading === true
        )}
      </Tab>
      {props.hasDiscover ? (
        <Tab
          eventKey="discover"
          title={tabTitle(
            <>
              <Icon className="mr-1" icon={faSatelliteDish} />
              {t("sdl.general.discover")}
            </>,
            props.discover ?? null,
            props.discoverLoading
          )}
        >
          {list(
            "discover",
            props.discover ?? null,
            props.discoverError ?? null,
            props.discoverLoading === true,
            { status: props.discoverStatus, extra: props.discoverExtra }
          )}
        </Tab>
      ) : null}
    </Tabs>
  );
}
