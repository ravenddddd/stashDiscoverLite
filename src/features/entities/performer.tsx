/**
 * One performer's page.
 *
 * Cards used to open a floating panel; v20 opens the full page instead, so a
 * performer can be linked, reloaded and gone back to like any other view. The
 * header and the profile lookup are the performer's own; the tabs below are
 * the shared entity page (`entity-panel`).
 */
import { boxPerformerProfile } from "@/api/catalog";
import { performerRow, type PerformerListRow } from "@/api/performers";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { boxNameForEndpoint } from "@/lib/box-name";
import { pageActions } from "@/features/discover/context";
import { pageState as state } from "@/features/discover/state";
import { resolveBase } from "@/features/discover/data/base";
import { loadLinkedPerformers } from "@/features/discover/data/source";
import type { SceneItemLike } from "./scenes";
import { StatePanel } from "@/ui/scene-list/state";
import type { PerformerDetail } from "@/native/PerformerPage";
import { PerformerPage } from "@/native/PerformerPage";
import { EntityStateButtons } from "@/features/entity/state/entity-state-buttons";
import { useEntityState } from "@/features/entity/state/use-entity-state";
import { IgnoredNotice } from "@/features/entity/state/ignored-notice";
import { EntityActions } from "@/features/entity/links";
import { ImportEntityButton } from "@/features/entity/import/import-entity";
import {
  EntitySceneTabs,
  entitySourceSwitch,
  stashIdsOn,
  subscriptionSince,
  useEntityWorks,
  usePanelFilters,
} from "./panel";

interface PanelPerformer {
  stashId: string;
  name?: string;
  image?: string;
  localId?: string | null;
  aliases?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

export interface PerfTarget extends PanelPerformer {
  src: "co" | "hot" | "cached";
  /** The source the performer's id belongs to; ids are per source. */
  endpoint?: string;
  scenes?: number;
  items?: unknown[];
  coWith?: Array<{ name: string }>;
  rank?: number;
  sceneCount?: number;
}

interface PerfGroup {
  performer: PanelPerformer;
  items: SceneItemLike[];
  newest?: string;
  /** The source the group's performer id belongs to, when the card knows it. */
  endpoint?: string;
}

/** Open one performer's page (the filter view) from a card. */
export function openPerformer(payload: PerfTarget): void {
  // A card from another source still opens its own source's page.
  state.perfEndpoint = payload.endpoint ? String(payload.endpoint) : null;
  // Co-star and trending cards say nothing about new releases: the page
  // opens on the full list and the reader can pick the recent tab.
  openPerfFilterGroup(
    {
      performer: {
        stashId: payload.stashId,
        localId: payload.localId ?? null,
        name: payload.name || "",
        image: payload.image || null,
        gender: payload.gender,
        birthdate: payload.birthdate,
        country: payload.country,
        aliases: payload.aliases,
      },
      items: payload.items || [],
      newest: "",
    },
    null
  );
}

/** Opens the performer filter view, remembering where the reader came from. */
export function openPerfFilter(
  group: unknown,
  tab?: "recent" | "scenes" | null
): void {
  // A card that counted new releases lands on those: the recent tab. A card
  // whose group carries no scenes (the overview's backend rows) names it.
  const items = (group as PerfGroup | null)?.items;
  openPerfFilterGroup(
    group,
    tab !== undefined
      ? tab
      : Array.isArray(items) && items.length
        ? "recent"
        : null
  );
}

function openPerfFilterGroup(group: unknown, tab: string | null): void {
  state.perfGroup = group;
  // A card from the overview's store rows names its source; a card that does
  // not still has the page's own endpoint (or the address's).
  const endpoint = (group as PerfGroup | null)?.endpoint;
  if (endpoint) state.perfEndpoint = String(endpoint);
  state.perfFrom = state.view || "performers";
  state.perfTab = tab;
  pageActions().switchView("perfFilter");
}

/**
 * The source the page's performer id belongs to.
 *
 * A card and the address both name it up front; a hand-typed address that
 * does not resolves the same first-enabled source the lists would read.
 */
function usePerformerEndpoint(): string {
  const direct = String(state.perfEndpoint || "");
  const [resolved, setResolved] = React.useState(direct);
  React.useEffect(() => {
    if (direct) {
      setResolved(direct);
      return;
    }
    let live = true;
    resolveBase()
      .then((base) => {
        if (live) setResolved(base.source.endpoint);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [direct]);
  return resolved;
}

/** The page's header fields from one store row. */
function groupFromRow(row: PerformerListRow, stashId: string): PerfGroup {
  return {
    performer: {
      stashId,
      localId: row.local_id,
      name: row.name,
      image: row.image ?? undefined,
      gender: row.gender ?? undefined,
      birthdate: row.birth_date ?? undefined,
      country: row.country ?? undefined,
    },
    items: [],
    newest: row.newest || "",
  };
}

export function PerfFilterView(): unknown {
  const group = state.perfGroup as PerfGroup | null;
  const endpoint = usePerformerEndpoint();
  const wantedId = state.perfId;
  const performer = group?.performer;
  // Set once an import has given the source-only performer a local record; the
  // group itself is immutable and still says "no local id". Stored with its
  // stash id: another performer's page must never reuse this local record.
  const [imported, setImported] = React.useState<{
    stashId: string;
    localId: string;
  } | null>(null);
  // Cards (co-star, trending, cached) carry no local id, so a performer who is
  // already in the library was drawn as source-only: no state controls, and an
  // "Import" button for a record that exists. The link is resolved once below;
  // it is stored with its stash id so a later group cannot reuse it.
  const [resolved, setResolved] = React.useState<{
    stashId: string;
    localId: string;
  } | null>(null);
  const performerStashId = String(performer?.stashId ?? "");
  const resolvedId =
    resolved && performerStashId && resolved.stashId === performerStashId
      ? resolved.localId
      : null;
  const importedId =
    imported && performerStashId && imported.stashId === performerStashId
      ? imported.localId
      : null;
  const localId = performer?.localId || importedId || resolvedId;
  // Stored with the entity it describes: a record that arrives after the page
  // moved to another performer is ignored, not painted under the new one.
  const detailKey = localId
    ? `local:${localId}`
    : `box:${endpoint}:${performerStashId}`;
  const [detailState, setDetailState] = React.useState<{
    key: string;
    data: PerformerDetail;
  } | null>(null);
  const detail = detailState?.key === detailKey ? detailState.data : null;
  // The header paints immediately from what the card carried; the source's
  // fuller profile arrives a moment later and fills the fields in place.
  const [detailLoading, setDetailLoading] = React.useState(true);

  // A deep link names the performer, not the group: ask the store for their
  // row, and fall back to the library's link lookup when the store has never
  // seen the id.
  React.useEffect(() => {
    if (group || !wantedId || !endpoint) return;
    let live = true;
    // The address names the source as well as the id: resolving against the
    // settings' first source would look for this id among another source's
    // links and miss the local record (its other source links then vanish).
    const linkedGroup = () =>
      loadLinkedPerformers([endpoint])
        .then((linked) => {
          if (!live) return;
          const local = linked.find((entry) => entry.stashId === wantedId);
          state.perfGroup = {
            performer: {
              stashId: wantedId,
              localId: local?.localId ?? "",
              name: local?.name ?? "",
              image: local?.image ?? null,
            },
            items: [],
            newest: "",
          } as PerfGroup;
          pageActions().render();
        })
        .catch(() => undefined);
    performerRow(endpoint, wantedId)
      .then((row) => {
        if (!live) return;
        if (!row) return linkedGroup();
        state.perfGroup = groupFromRow(row, wantedId);
        pageActions().render();
      })
      .catch(() => {
        if (live) void linkedGroup();
      });
    return () => {
      live = false;
    };
  }, [group, wantedId, endpoint]);

  // The card path: ask the library whether this source id already has a local
  // record. The query is one per source (memoized in data/source), and a
  // performer with no link simply stays source-only.
  React.useEffect(() => {
    if (!group || !performer) return;
    if (performer.localId || importedId) return;
    const stashId = String(performer.stashId || "");
    if (!stashId || !endpoint) return;
    let live = true;
    loadLinkedPerformers([endpoint])
      .then((linked) => {
        if (!live) return;
        const local = linked.find((entry) => entry.stashId === stashId);
        if (local?.localId) setResolved({ stashId, localId: local.localId });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [
    group,
    performer,
    performer?.localId,
    performer?.stashId,
    importedId,
    endpoint,
  ]);

  React.useEffect(() => {
    setDetailLoading(true);
    let live = true;
    const done = () => {
      if (live) setDetailLoading(false);
    };
    if (localId) {
      // In the library: the local record is the fuller profile.
      pageActions()
        .callGQL<{ findPerformer?: Record<string, unknown> | null }>(
          "query($id:ID!){findPerformer(id:$id){id image_path gender birthdate country alias_list ethnicity hair_color eye_color height_cm measurements fake_tits career_start career_end stash_ids{endpoint stash_id}}}",
          { id: localId }
        )
        .then((data) => {
          if (live && data?.findPerformer) {
            const found = data.findPerformer as Record<string, unknown>;
            setDetailState({
              key: detailKey,
              data: {
                ...(found as PerformerDetail),
                image: String(found.image_path ?? ""),
              },
            });
          }
        })
        .catch(() => undefined)
        .finally(done);
    } else {
      // Not in the library: ask the source for the full record. The server
      // keeps it for a week, so this is one request per performer, not per
      // visit.
      boxPerformerProfile(endpoint, String(performer?.stashId ?? ""))
        .then((profile) => {
          if (!live || !profile) return;
          setDetailState({
            key: detailKey,
            data: {
              // Name and portrait too: a direct link has no card to carry them.
              name: profile.name,
              image: profile.image,
              gender: profile.gender,
              birth_date: profile.birth_date,
              country: profile.country,
              aliases: profile.aliases,
              ethnicity: profile.ethnicity,
              hair_color: profile.hair_color,
              eye_color: profile.eye_color,
              height_cm: profile.height,
              measurements: measurementsOf(profile),
              fake_tits: profile.breast_type,
              tattoos: bodyMods(profile.tattoos),
              piercings: bodyMods(profile.piercings),
              career_start: profile.career_start_year
                ? String(profile.career_start_year)
                : null,
              career_end: profile.career_end_year
                ? String(profile.career_end_year)
                : null,
            },
          });
        })
        .catch(() => undefined)
        .finally(done);
    }
    return () => {
      live = false;
    };
  }, [detailKey, localId, endpoint, performer?.stashId]);

  // The list is the performer's works as this plugin already knows them; see
  // `useEntityWorks`.
  const stashId = String(performer?.stashId ?? "");
  // The state lives on the local record, so a source-only performer has none.
  const entityState = useEntityState("performer", localId ?? null);
  const filters = usePanelFilters();
  const activeTab =
    state.perfTab === "recent"
      ? "recent"
      : state.perfTab === "costars"
        ? "costars"
        : "scenes";
  // The recent tab is the subscription window's read, not a slice of the
  // works list: same performer, same filters, one `since` apart.
  const since = subscriptionSince();
  // A local performer may be linked to more than one source id; the list is
  // their union, the way the injected tab already reads it.
  const worksStashIds = stashIdsOn(detail?.stash_ids, endpoint);
  const worksState = useEntityWorks({
    endpoint,
    entity: "performer",
    target: stashId,
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "scenes",
  });
  const recentState = useEntityWorks({
    endpoint,
    entity: "performer",
    target: stashId,
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "recent",
    since: since,
  });
  // The co-starred tab: this performer's missing scenes that a followed
  // performer also appears in, the same set the co list counts.
  const coStarsState = useEntityWorks({
    endpoint,
    entity: "performer",
    target: stashId,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "costars",
    coStarred: true,
  });
  const pageTo = (
    which: "recent" | "scenes" | "costars",
    next: number
  ): Promise<void> => {
    pageActions().setPage?.(next);
    const read =
      which === "recent"
        ? recentState
        : which === "costars"
          ? coStarsState
          : worksState;
    return read.goTo(next);
  };

  if (!group || !endpoint || !performer) {
    return wantedId ? (
      <StatePanel kind="loading" />
    ) : (
      <StatePanel kind="empty" message={t("dp.panel.openFromPerformer")} />
    );
  }

  // The sources this performer is linked to, and the page-level switch
  // between them. A source-only performer has just the one.
  const sourceLinks = (
    (
      detail as {
        stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
      } | null
    )?.stash_ids ?? []
  ).filter((link) => link?.endpoint && link?.stash_id);
  const resolvedLinks = sourceLinks.length
    ? sourceLinks
    : endpoint && performer?.stashId
      ? [{ endpoint, stash_id: String(performer.stashId) }]
      : [];

  return (
    <PerformerPage
      loading={detailLoading}
      sourceOnly={!localId}
      titleExtra={
        localId ? (
          <EntityStateButtons
            state={entityState.state}
            onSet={entityState.set}
          />
        ) : null
      }
      detailsActions={
        localId ? (
          <EntityActions kind="performer" id={localId} />
        ) : detail && stashId ? (
          <ImportEntityButton
            kind="performer"
            endpoint={endpoint}
            stashId={stashId}
            profile={{
              name: detail.name || performer.name,
              image: detail.image || performer.image,
              gender: detail.gender || performer.gender,
              birthDate:
                detail.birth_date || detail.birthdate || performer.birthdate,
              country: detail.country || performer.country,
              aliases: detail.alias_list || detail.aliases || performer.aliases,
              ethnicity: detail.ethnicity,
              hairColor: detail.hair_color,
              eyeColor: detail.eye_color,
              heightCm: detail.height_cm,
              measurements: detail.measurements,
              fakeTits: detail.fake_tits,
              careerStart: detail.career_start,
              careerEnd: detail.career_end,
              tattoos: detail.tattoos,
              piercings: detail.piercings,
            }}
            onImported={(id) =>
              setImported({ stashId: performerStashId, localId: id })
            }
          />
        ) : null
      }
      profile={{
        name: performer.name || detail?.name || undefined,
        // An in-library performer's detail is the local record, whose
        // `image_path` is the Stash portrait. The source image is only the
        // first paint and the fallback; it must not win once the local row
        // has arrived, or this header disagrees with the scene-card popover.
        image: detail?.image || performer.image || undefined,
        gender: detail?.gender || performer.gender,
        birthDate:
          detail?.birth_date || detail?.birthdate || performer.birthdate,
        country: detail?.country || performer.country,
        aliases:
          detail?.alias_list ||
          detail?.aliases ||
          performer.aliases ||
          undefined,
        ethnicity: detail?.ethnicity,
        hairColor: detail?.hair_color,
        eyeColor: detail?.eye_color,
        heightCm: detail?.height_cm,
        measurements: detail?.measurements,
        fakeTits: detail?.fake_tits,
        careerStart: detail?.career_start,
        careerEnd: detail?.career_end,
        // The link belongs to the profile: it appears with the fields.
        stashIds: detailLoading
          ? undefined
          : (detail?.stash_ids?.filter((id) => id?.endpoint && id?.stash_id)
              .length
              ? detail.stash_ids
              : [{ endpoint, stash_id: performer.stashId }]
            ).map((id) => ({
              endpoint: String(id.endpoint),
              stash_id: String(id.stash_id),
              name: boxNameForEndpoint(String(id.endpoint)),
            })),
      }}
    >
      {entityState.state === "ignored" ? (
        <IgnoredNotice onRestore={() => entityState.set(null)} />
      ) : (
        <EntitySceneTabs
          id="sdl-perf-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchPerfTab?.(key);
          }}
          recentLabel={t("dp.perf.recent")}
          recent={recentState.page}
          works={worksState.page}
          coStars={coStarsState.page}
          recentError={recentState.error}
          worksError={worksState.error}
          coStarsError={coStarsState.error}
          onPage={pageTo}
          includeUpcoming={filters.includeUpcoming}
          sceneState={filters.sceneState}
          sourceSwitch={entitySourceSwitch(
            "performer",
            resolvedLinks,
            endpoint
          )}
        />
      )}
    </PerformerPage>
  );
}

/**
 * `[{location, description}]` -> the one string Stash stores, one line each.
 *
 * Stash's own stash-box query asks for the same two subfields and keeps the
 * result as a multi-line string (`.detail-item-value` uses `pre-line`).
 */
function bodyMods(
  list: Array<{ location?: string; description?: string }> | undefined
): string | null {
  if (!Array.isArray(list) || !list.length) return null;
  const lines = list
    .map((item) => {
      const location = String(item?.location ?? "").trim();
      const description = String(item?.description ?? "").trim();
      if (location && description) return `${location}: ${description}`;
      return description || location;
    })
    .filter(Boolean);
  return lines.length ? lines.join("\n") : null;
}

/** `86D-58-85`: the source's four numbers as Stash's one string. */
function measurementsOf(profile: {
  band_size?: number;
  cup_size?: string;
  waist_size?: number;
  hip_size?: number;
}): string | null {
  const band = profile.band_size
    ? `${profile.band_size}${profile.cup_size ?? ""}`
    : "";
  const waist = profile.waist_size ? String(profile.waist_size) : "";
  const hip = profile.hip_size ? String(profile.hip_size) : "";
  const parts = [band, waist, hip];
  return parts.some(Boolean) ? parts.join("-").replace(/^-+|-+$/g, "") : null;
}
