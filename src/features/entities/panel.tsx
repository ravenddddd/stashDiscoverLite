/**
 * The shared body of the three entity pages.
 *
 * A performer, a studio and a tag page are the same page: a native detail
 * header, then two tabs — the subscription window ("recent") and everything
 * the catalog holds ("scenes") — and the same scene list under each. Only the
 * header and the profile lookup belong to the kind; everything below them is
 * here, so the released/scene filters, the works read and the tab wiring are
 * written once.
 */
import { SCENE_SAVED_EVENT } from "@/constants";
import { PagedList } from "@/data/paged-list";
import type { EntityWorksPage } from "@/data/entity-works";
import { storedSceneWindow } from "@/data/scene-window";
import { filterFromPage } from "@/features/filter/host";
import {
  criteriaSeeded,
  readSceneCriteria,
} from "@/features/filter/scene-criteria";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { seedEntityCriteriaModel } from "./criteria";
import {
  pluginSettingsSnapshot,
  readPluginSettings,
} from "@/config/plugin-settings";
import {
  effectiveIncludeUpcoming,
  effectiveSceneState,
  effectiveShowOwned,
} from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { boxNameForEndpoint } from "@/lib/box-name";
import { recentCutoffDate } from "@/lib/dates";
import { errText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { Badge, FormattedMessage, Tab, Tabs } from "@/native/stash";
import type { StashID } from "@/native/components/Shared/StashIdPill";
import { React } from "@/ui/react";
import { pageActions } from "@/features/core/context";
import { resolveBase } from "@/features/core/data/base";
import { pageSize, pageState as state } from "@/features/core/state";
import { EntitySourceSwitch } from "./source-switch";
import { FilterScenes } from "./scenes";

export type EntityKind = "performer" | "studio" | "tag";

/**
 * The source an entity page reads.
 *
 * A card's address names it up front; a hand-typed address that does not
 * resolves the rule every dataset applies (`resolveBase`): the list's page
 * layer, this tab's pick, then the settings' order. `ready` is false until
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
  }>(() =>
    named ? { endpoint: named, ready: true } : { endpoint: "", ready: false }
  );
  React.useEffect(() => {
    if (named) {
      setResolved((value) =>
        value.endpoint === named && value.ready
          ? value
          : { endpoint: named, ready: true }
      );
      return;
    }
    let live = true;
    setResolved((value) =>
      value.ready ? { endpoint: "", ready: false } : value
    );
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
  return resolved;
}

/**
 * The subscription window's cutoff, from the same setting the feed read uses.
 *
 * Computed rather than read from the `subscribed` dataset: the entity pages
 * no longer load the feed, and the window is a setting, not the feed's fact.
 */
export function subscriptionSince(): string | null | undefined {
  const yml = pluginSettingsSnapshot();
  if (!yml) return undefined;
  const days = Number(yml.recentDays);
  return recentCutoffDate(Number.isFinite(days) && days > 0 ? days : 30);
}

/**
 * The two filters the pages read, and whether the settings that answer for
 * them have landed. Both are criteria: an address that names them answers
 * directly, and only an address without them falls back to the session pick
 * and the setting (config/list-preferences). The seed
 * runs here, once the settings are in, so the address carries them too.
 */
export function usePanelFilters(): {
  includeUpcoming: boolean;
  /** Null means the list applies no state filter. */
  sceneState: SceneStateFilter | null;
  includeOwned: boolean;
  ready: boolean;
} {
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((value) => {
        if (live) setSettings(value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!live) return;
        // The window and the state are criteria on this page; seed an address
        // that names none before the first works read, so the list and its
        // address agree from the start.
        pageActions().seedSceneCriteria?.();
        setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);

  // The criteria answer once the page has seeded them. An absent window is
  // both ends once criteria exist; before that the session pick and the
  // setting answer, the way the scenes lists open.
  const model = filterFromPage(
    { criteria: state.criteria },
    FilmListFilterOptions
  );
  const defaults = {
    includeUpcoming: effectiveIncludeUpcoming(null, settings),
    sceneState: effectiveSceneState(null, settings),
    showOwned: effectiveShowOwned(settings),
  };
  const seeded = criteriaSeeded(state.criteria, window.location.search);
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
interface EntityWorksRead {
  /** The page the read answered; null while the first one runs. */
  page: EntityWorksPage | null;
  /** Why the read failed, in words; null otherwise. */
  error: string | null;
  /** Whether a read is in flight. */
  loading: boolean;
  /** Move the list to a page; the machine writes the number and queues it. */
  goTo(page: number): Promise<void>;
}

/**
 * A counter bumped when the rows a page holds in component state go stale.
 *
 * The dataset lists reload through the page's own listener; the entity pages
 * read their works once per filter, so an ignore (or an imported scene,
 * which takes one out of "missing") has to re-run that read. The tab pages
 * repaint from their in-hand rows; this is the same signal for the React
 * lists.
 */
function useCatalogRevision(): number {
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    const bump = () => setRevision((value) => value + 1);
    window.addEventListener("sdl:ignore-changed", bump);
    window.addEventListener(SCENE_SAVED_EVENT, bump);
    return () => {
      window.removeEventListener("sdl:ignore-changed", bump);
      window.removeEventListener(SCENE_SAVED_EVENT, bump);
    };
  }, []);
  return revision;
}

/** The box ids one local record carries on this source, deduplicated. */
export function stashIdsOn(
  links:
    | ReadonlyArray<{ endpoint?: string | null; stash_id?: string | null }>
    | null
    | undefined,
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
 * The Discover entity pages are the cached view: their read never walks the
 * source (`loadStoredWorksPage`), unlike the injected tab's stream. The tab
 * on screen follows the pager; the others stay on their first page, so a
 * page turn costs one read, not three.
 */
export function useEntityWorks(input: {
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
  /** The tab is on screen: only it follows the pager. */
  active?: boolean;
  /** Read the performer's missing scenes shared with a followed performer. */
  coStarred?: boolean;
  /** The subscription window's cutoff, for the recent tab. */
  since?: string | null;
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
  const active = input.active !== false;
  const since = input.since ?? undefined;
  const revision = useCatalogRevision();
  const perPage = pageSize();
  const sort = state.sortKey;
  const direction = state.sortDir;
  const seed = state.sortSeed || undefined;
  const query = state.search;
  const criteriaKey = state.criteria.join("|");
  const wanted = active ? Math.max(1, state.page) : 1;
  // Everything the read depends on, in one string: the same inputs are the
  // same page, and a page turn re-reads only what changed.
  const key = [
    endpoint,
    entity,
    target,
    stashKey,
    since ?? "",
    coStarred ? "co" : "all",
    includeOwned ? "owned" : "missing",
    criteriaKey,
    sort,
    direction,
    String(seed ?? ""),
    query,
    perPage,
    revision,
  ].join("|");
  const [page, setPage] = React.useState<EntityWorksPage | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const loaded = React.useRef<{ key: string; page: number } | null>(null);
  // The read's inputs as they are now; the machine's host reads this ref at
  // call time, so the instance is created once per hook rather than per render.
  const inputs = React.useRef({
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
    ready,
    key,
  });
  inputs.current = {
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
    ready,
    key,
  };

  const listRef = React.useRef<PagedList<EntityWorksPage> | null>(null);
  if (!listRef.current) {
    listRef.current = new PagedList<EntityWorksPage>({
      signature: () => inputs.current.key,
      page: () => (inputs.current.active ? Math.max(1, state.page) : 1),
      setPage: (next) => pageActions().setPage?.(next),
      perPage: () => inputs.current.perPage,
      read: async (wantedPage) => {
        const c = inputs.current;
        if (!c.ready || !c.endpoint || !c.target) {
          throw new Error("the entity is not ready");
        }
        // The window and the state are criteria, like the dialog's own. An
        // address the seed has not reached yet answers with the toolbar
        // values; once criteria exist, an absent window is both ends.
        let model = filterFromPage(
          { criteria: state.criteria },
          FilmListFilterOptions
        );
        if (!criteriaSeeded(state.criteria, window.location.search)) {
          model = seedEntityCriteriaModel(
            model,
            c.includeUpcoming,
            c.sceneState,
            c.includeOwned
          );
        }
        const source = storedSceneWindow({
          box: {
            endpoint: c.endpoint,
            name: boxNameForEndpoint(c.endpoint),
          },
          entityType: c.entity,
          // The co-stars read is the source's own pair count, named by one
          // id; the works lists are the local entity's whole filmography.
          stashIds: c.coStarred
            ? [c.target]
            : c.stashKey.split(",").filter(Boolean),
          perPage: c.perPage,
          coStarred: c.coStarred,
          since: c.since,
          sort: c.sort || undefined,
          direction: c.direction,
          seed: c.seed,
          q: c.query || undefined,
          criteria: model.makeFilter(),
          includeOwned: c.includeOwned,
        });
        return source.read(wantedPage);
      },
      apply: (result) => {
        setPage(result);
        setError(null);
      },
      loading: (on) => setLoading(on),
      error: (failure) => {
        // A failed read is the shell's error panel, not an empty list.
        setPage(null);
        setError(errText(failure));
      },
    });
  }
  const list = listRef.current;

  // A new question (the entity, the filters, the tab) opens its page; a page
  // turn goes through `goTo` and is queued by the machine if one is running.
  React.useEffect(() => {
    if (!ready || !endpoint || !target) return;
    if (loaded.current?.key === key && loaded.current.page === wanted) return;
    loaded.current = { key, page: wanted };
    void list.open(wanted);
  }, [list, key, wanted, ready, endpoint, target]);

  const goTo = React.useCallback(
    (next: number): Promise<void> => {
      loaded.current = { key: inputs.current.key, page: next };
      return list.turnTo(next).then(() => undefined);
    },
    [list]
  );

  return { page, error, loading, goTo };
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
    setForKey(`${endpoint} ${wantedId}`);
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

  const current = `${endpoint} ${wantedId}`;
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
  activeTab: "recent" | "scenes" | "costars";
  onSelect(tab: string | null): void;
  recentLabel: string;
  works: EntityWorksRead;
  recent: EntityWorksRead;
  /** The performer's co-starred tab; the other pages have no such tab. */
  coStars?: EntityWorksRead;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter | null;
  sourceSwitch: unknown;
}): unknown {
  const pageTo = (
    which: "recent" | "scenes" | "costars",
    next: number
  ): Promise<void> => {
    const read =
      which === "recent"
        ? props.recent
        : which === "costars"
          ? props.coStars
          : props.works;
    return read ? read.goTo(next) : Promise.resolve();
  };
  return (
    <EntitySceneTabs
      id={props.id}
      activeTab={props.activeTab}
      onSelect={props.onSelect}
      recentLabel={props.recentLabel}
      recent={props.recent.page}
      works={props.works.page}
      coStars={props.coStars?.page}
      recentLoading={props.recent.loading}
      worksLoading={props.works.loading}
      coStarsLoading={props.coStars?.loading}
      recentError={props.recent.error}
      worksError={props.works.error}
      coStarsError={props.coStars?.error}
      onPage={pageTo}
      includeUpcoming={props.includeUpcoming}
      sceneState={props.sceneState}
      sourceSwitch={props.sourceSwitch}
    />
  );
}

/**
 * The two tabs every entity page ends with.
 *
 * A pane is mounted only while it is shown (`mountOnEnter`/`unmountOnExit`),
 * so the card grid underneath lays itself out again whenever the reader comes
 * back to it. The title is Stash's `TabTitleCounter` shape — the label plus a
 * pill with the list's size.
 */
function EntitySceneTabs(props: {
  /** Stash's `Tabs` wants a unique id per page. */
  id: string;
  activeTab: "recent" | "scenes" | "costars";
  onSelect(tab: string | null): void;
  /** The recent tab's label, e.g. `dp.studio.recent`. */
  recentLabel: string;
  recent: EntityWorksPage | null;
  works: EntityWorksPage | null;
  recentLoading?: boolean;
  worksLoading?: boolean;
  /**
   * The performer's co-starred scenes; omitted on studio and tag pages, whose
   * performers do not co-star in the same sense. `null` while the read runs.
   */
  coStars?: EntityWorksPage | null;
  coStarsLoading?: boolean;
  recentError?: string | null;
  worksError?: string | null;
  coStarsError?: string | null;
  /** The pager moved: write the page and read that tab's window. */
  onPage(
    which: "recent" | "scenes" | "costars",
    next: number
  ): void | Promise<void>;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter | null;
  sourceSwitch: unknown;
}): unknown {
  const tabTitle = (label: unknown, page: EntityWorksPage | null): unknown => (
    <>
      {label}
      {page ? (
        <Badge
          className="left-spacing"
          pill
          variant="secondary"
          data-value={String(page.count)}
        >
          {new Intl.NumberFormat().format(page.count)}
        </Badge>
      ) : null}
    </>
  );

  // Both tabs are the same list; only the page and the label differ. The
  // read's state goes to the shared shell, which keeps the toolbar in place
  // and draws the loading or error panel in the list area.
  const list = (
    which: "recent" | "scenes" | "costars",
    page: EntityWorksPage | null,
    error: string | null,
    loading = false
  ): unknown => (
    <FilterScenes
      page={page}
      loading={loading}
      error={error}
      onPage={(next) => props.onPage(which, next)}
      onReleasedOnly={(releasedOnly) => {
        // The page layer: the address carries it, the shell re-reads with it.
        pageActions().setIncludeUpcoming?.(!releasedOnly);
      }}
      onSceneState={(next) => pageActions().setSceneState?.(next)}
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
      <Tab eventKey="recent" title={tabTitle(props.recentLabel, props.recent)}>
        {list(
          "recent",
          props.recent,
          props.recentError ?? null,
          props.recentLoading === true
        )}
      </Tab>
      <Tab
        eventKey="scenes"
        title={tabTitle(<FormattedMessage id="scenes" />, props.works)}
      >
        {list(
          "scenes",
          props.works,
          props.worksError ?? null,
          props.worksLoading === true
        )}
      </Tab>
      {props.coStars !== undefined ? (
        <Tab
          eventKey="costars"
          title={tabTitle(t("sdl.entities.tab.costars"), props.coStars)}
        >
          {list(
            "costars",
            props.coStars,
            props.coStarsError ?? null,
            props.coStarsLoading === true
          )}
        </Tab>
      ) : null}
    </Tabs>
  );
}
