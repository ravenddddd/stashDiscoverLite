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
import { catalogScenes } from "@/api/catalog";
import { performerScenes } from "@/api/performers";
import { SCENE_SAVED_EVENT } from "@/constants";
import {
  criteriaFromSearch,
  criteriaValuesOf,
  filterFromPage,
} from "@/ui/scene-filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import { seedEntityCriteriaModel } from "../data/entity-criteria";
import {
  pluginSettingsSnapshot,
  readPluginSettings,
} from "@/config/plugin-settings";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import {
  effectiveSceneState,
  type SceneStateFilter,
} from "@/config/scene-state";
import { boxNameForEndpoint } from "@/lib/box-name";
import { recentCutoffDate } from "@/lib/dates";
import { errText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { Badge, FormattedMessage, Tab, Tabs } from "@/native/stash";
import type { StashID } from "@/native/details";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { catalogSceneItem } from "../data/catalog";
import { pageState as state } from "../state";
import { EntitySourceSwitch } from "../ui/entity-source-switch";
import { FilterScenes, type SceneItemLike } from "./entity-scenes";

export type EntityKind = "performer" | "studio" | "tag";

/** The source the page's datasets were built from. */
export function currentSource():
  | { endpoint: string; name?: string }
  | undefined {
  const latest = state.d.subscribed as
    | { source: { endpoint: string; name?: string } }
    | undefined;
  return latest?.source;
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
 * The works released inside the subscription window, newest first is the
 * list's own sort. `since` is the same cutoff the "subscribed recent" view
 * reads with, so the two always agree.
 */
export function recentWorks(
  works: SceneItemLike[] | null,
  since: string | null | undefined
): SceneItemLike[] | null {
  if (!works) return null;
  const cutoff = String(since ?? "").slice(0, 10);
  if (!cutoff) return works;
  return works.filter((item) => {
    const date = String(item.scene?.release_date ?? "").slice(0, 10);
    return !!date && date >= cutoff;
  });
}

/**
 * The two filters the pages read, and whether the settings that answer for
 * them have landed. Both are criteria: an address that names them answers
 * directly, and only an address without them falls back to the session pick
 * and the setting (config/released-preference, config/scene-state). The seed
 * runs here, once the settings are in, so the address carries them too.
 */
export function usePanelFilters(): {
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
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
  const released = criteriaValuesOf(model, "released");
  const seeded =
    state.criteria.length > 0 ||
    criteriaFromSearch(window.location.search).length > 0;
  const includeUpcoming = released?.length
    ? released.includes("upcoming")
    : seeded
      ? true
      : effectiveIncludeUpcoming(state.includeUpcoming, settings);
  const states = criteriaValuesOf(model, "scene_state");
  const sceneState =
    (states?.[0] as SceneStateFilter | undefined) ??
    effectiveSceneState(state.sceneState, settings);
  return { includeUpcoming, sceneState, ready };
}

/**
 * The entity's works, as the catalog already knows them: a local read, no
 * source request. Discover is "missing only" everywhere, and the unreleased
 * rows follow the released filter.
 */
export interface EntityWorks {
  /** The rows, once the read answered; null while it runs. */
  rows: SceneItemLike[] | null;
  /** Why the read failed, in words; null otherwise. */
  error: string | null;
  /** Whether the read is in flight (or has not been asked yet). */
  loading: boolean;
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

export function useEntityWorks(input: {
  endpoint: string;
  entity: EntityKind;
  /** The entity's id on that source; empty when the address names none. */
  target: string;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
  /** The settings have landed: the filters are final. */
  ready: boolean;
  /** Read the performer's missing scenes shared with a followed performer. */
  coStarred?: boolean;
}): EntityWorks {
  const { endpoint, entity, target, includeUpcoming, sceneState, ready } =
    input;
  const coStarred = input.coStarred === true;
  const revision = useCatalogRevision();
  const query = state.search;
  const [works, setWorks] = React.useState<SceneItemLike[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!endpoint || !target || !ready) return;
    let live = true;
    setWorks(null);
    setError(null);
    // The window and the state are criteria, like the dialog's own. An
    // address the seed has not reached yet (no criteria at all) answers with
    // the toolbar values, the way the scenes lists open; once criteria exist,
    // an absent window is both ends, as the server reads it.
    let model = filterFromPage(
      { criteria: state.criteria },
      FilmListFilterOptions
    );
    const seeded =
      state.criteria.length > 0 ||
      criteriaFromSearch(window.location.search).length > 0;
    if (!seeded) {
      model = seedEntityCriteriaModel(model, includeUpcoming, sceneState);
    }
    const criteria = model.makeFilter();
    const read = coStarred
      ? performerScenes({
          endpoint,
          performerId: target,
          q: query || undefined,
          criteria,
          limit: 0,
        })
      : catalogScenes({
          endpoint,
          ...(entity === "performer"
            ? { performer: target }
            : entity === "studio"
              ? { studio: target }
              : { tag: target }),
          missingOnly: true,
          q: query || undefined,
          criteria,
          limit: 0,
        });
    read
      .then((result) => {
        if (!live || !result) return;
        const box = {
          endpoint,
          name: boxNameForEndpoint(endpoint),
        };
        setWorks(
          (result?.scenes ?? []).map(
            (row) => catalogSceneItem(box, row) as unknown as SceneItemLike
          )
        );
      })
      .catch((failure: unknown) => {
        // A failed read is the shell's error panel, not an empty list: the
        // page used to show nothing and look like "no works".
        if (live) {
          setError(errText(failure));
          setWorks([]);
        }
      });
    return () => {
      live = false;
    };
  }, [
    endpoint,
    entity,
    target,
    includeUpcoming,
    sceneState,
    ready,
    coStarred,
    revision,
    query,
    // A new array every pass: the encoded form is what says "these criteria".
    state.criteria.join("|"),
  ]);

  return { rows: works, error, loading: works === null && !error };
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
  /** Bumped when the entity gains a local record (an import): re-resolve. */
  version?: number;
}): {
  profile: Profile | undefined;
  loading: boolean;
  sourceOnly: boolean;
  /** The local record's id, when the profile came from the library. */
  localId: string | null;
} {
  const [profile, setProfile] = React.useState<Profile | undefined>(undefined);
  const [loading, setLoading] = React.useState(true);
  // True when the record came from the source: the name then carries the
  // cloud marker, as it does on the cards.
  const [sourceOnly, setSourceOnly] = React.useState(false);
  // The local record's id, which is what a custom field is written on.
  const [localId, setLocalId] = React.useState<string | null>(null);
  // The loaders are rebuilt on every render; the effect re-runs on the id.
  const loaders = React.useRef(input);
  loaders.current = input;
  const { endpoint, wantedId, version } = input;

  React.useEffect(() => {
    if (!endpoint || !wantedId) return;
    let live = true;
    setProfile(undefined);
    setSourceOnly(false);
    setLocalId(null);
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
        if (!live || !next) return;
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

  return { profile, loading, sourceOnly, localId };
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
 * The two tabs every entity page ends with.
 *
 * A pane is mounted only while it is shown (`mountOnEnter`/`unmountOnExit`),
 * so the card grid underneath lays itself out again whenever the reader comes
 * back to it. The title is Stash's `TabTitleCounter` shape — the label plus a
 * pill with the list's size.
 */
export function EntitySceneTabs(props: {
  /** Stash's `Tabs` wants a unique id per page. */
  id: string;
  activeTab: "recent" | "scenes" | "costars";
  onSelect(tab: string | null): void;
  /** The recent tab's label, e.g. `dp.studio.recent`. */
  recentLabel: string;
  recent: SceneItemLike[] | null;
  works: SceneItemLike[] | null;
  /** The works read is in flight; the shell draws its loading panel. */
  loading?: boolean;
  /** Why the works read failed, in words. */
  error?: string | null;
  /**
   * The performer's co-starred scenes; omitted on studio and tag pages, whose
   * performers do not co-star in the same sense. `null` while the read runs.
   */
  coStars?: SceneItemLike[] | null;
  coStarsLoading?: boolean;
  coStarsError?: string | null;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
  sourceSwitch: unknown;
}): unknown {
  const tabTitle = (label: unknown, list: SceneItemLike[] | null): unknown => (
    <>
      {label}
      {list ? (
        <Badge
          className="left-spacing"
          pill
          variant="secondary"
          data-value={String(list.length)}
        >
          {new Intl.NumberFormat().format(list.length)}
        </Badge>
      ) : null}
    </>
  );

  // Both tabs are the same list; only the items and the label differ. The
  // read's state goes to the shared shell, which keeps the toolbar in place
  // and draws the loading or error panel in the list area.
  const list = (
    items: SceneItemLike[],
    loading = props.loading === true,
    error = props.error ?? null
  ): unknown => (
    <FilterScenes
      items={items}
      loading={loading}
      error={error}
      releasedOnly={!props.includeUpcoming}
      onReleasedOnly={(releasedOnly) => {
        // The page layer: the address carries it, the shell re-reads with it.
        pageActions().setIncludeUpcoming?.(!releasedOnly);
      }}
      sceneState={props.sceneState}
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
        {list(props.recent ?? [])}
      </Tab>
      <Tab
        eventKey="scenes"
        title={tabTitle(<FormattedMessage id="scenes" />, props.works)}
      >
        {list(props.works ?? [])}
      </Tab>
      {props.coStars !== undefined ? (
        <Tab
          eventKey="costars"
          title={tabTitle(t("dp.perf.costars"), props.coStars)}
        >
          {list(
            props.coStars ?? [],
            props.coStarsLoading === true,
            props.coStarsError ?? null
          )}
        </Tab>
      ) : null}
    </Tabs>
  );
}
