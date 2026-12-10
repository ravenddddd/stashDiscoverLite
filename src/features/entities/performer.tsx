/**
 * One performer's page.
 *
 * Cards used to open a floating panel; v20 opens the full page instead, so a
 * performer can be linked, reloaded and gone back to like any other view. The
 * header and the profile lookup are the performer's own; the tabs below are
 * the shared entity page (`entity-panel`).
 */
import { boxPerformerProfile } from "@/api/box-profiles";
import { performerRow, type PerformerListRow } from "@/api/performers";
import { t } from "@/lib/i18n";
import { noBoxText } from "@/lib/failure-text";
import { React } from "@/ui/react";
import { SourceCloud } from "@/ui/source/source-cloud";
import { boxNameForEndpoint } from "@/lib/box-name";
import { pageActions } from "@/features/core/context";
import { pageState } from "@/features/core/state";
import { loadLinkedPerformers } from "@/features/core/data/source";
import type { SceneItemLike } from "./scenes";
import { StatePanel } from "@/ui/scene-list/state-panel";
import type { PerformerDetail } from "@/native/components/Performers/PerformerPage";
import { PerformerPage } from "@/native/components/Performers/PerformerPage";
import { EntityStateButtons } from "@/features/entity/state/buttons";
import { useEntityState } from "@/features/entity/state/hooks";
import { IgnoredNotice } from "@/features/entity/state/notice";
import { EntityActions } from "@/features/entity/links";
import { ImportEntityButton } from "./import-entity";
import {
  EntityWorksTabs,
  entitySourceSwitch,
  stashIdsOn,
  subscriptionSince,
  DiscoverExtra,
  DiscoverStatus,
  useEntityDiscover,
  useEntityEndpoint,
  useEntityProfile,
  useEntityWorks,
  usePanelFilters,
} from "./panel";
import type { StashID } from "@/native/components/Shared/StashIdPill";

/** The performer record the header reads, with the links the page keys by. */
type PerformerLoaded = PerformerDetail & { stashIds?: StashID[] };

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

export interface PerformerTarget extends PanelPerformer {
  /** The source the performer's id belongs to; ids are per source. */
  endpoint?: string;
  /** The rows the opening tab draws, when the card has them. */
  items?: unknown[];
}

interface PerformerGroup {
  performer: PanelPerformer;
  items: SceneItemLike[];
  newest?: string;
  /** The source the group's performer id belongs to, when the card knows it. */
  endpoint?: string;
}

/** Open one performer's page (the filter view) from a card. */
export function openPerformer(payload: PerformerTarget): void {
  // A card from another source still opens its own source's page.
  pageState.performerEndpoint = payload.endpoint
    ? String(payload.endpoint)
    : null;
  // Co-star and trending cards say nothing about new releases: the page
  // opens on the full list and the reader can pick the recent tab.
  openPerformerFilterGroup(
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
export function openPerformerFilter(
  group: unknown,
  tab?: "recent" | "scenes" | null
): void {
  // A card that counted new releases lands on those: the recent tab. A card
  // whose group carries no scenes (the overview's backend rows) names it.
  const items = (group as PerformerGroup | null)?.items;
  openPerformerFilterGroup(
    group,
    tab !== undefined
      ? tab
      : Array.isArray(items) && items.length
        ? "recent"
        : null
  );
}

function openPerformerFilterGroup(group: unknown, tab: string | null): void {
  pageState.performerGroup = group;
  // A card from the overview's store rows names its source; a card that does
  // not still has the page's own endpoint (or the address's).
  const endpoint = (group as PerformerGroup | null)?.endpoint;
  if (endpoint) pageState.performerEndpoint = String(endpoint);
  pageState.performerTab = tab;
  pageActions().switchView("performerFilter");
}

/**
 * The page's header fields from one store row.
 */
function groupFromRow(row: PerformerListRow, stashId: string): PerformerGroup {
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

export function PerformerFilterView(): unknown {
  const group = pageState.performerGroup as PerformerGroup | null;
  const { endpoint, ready: sourceReady } = useEntityEndpoint(
    pageState.performerEndpoint
  );
  const wantedId = pageState.performerId;
  const performer = group?.performer;
  const [importVersion, setImportVersion] = React.useState(0);
  const performerStashId = String(performer?.stashId ?? "");
  // The header paints from the card at once; the local or source record fills
  // it in place. A record for another performer is dropped by the hook.
  const seed: PerformerLoaded = {
    name: performer?.name || undefined,
    image: performer?.image || undefined,
    gender: performer?.gender,
    birthdate: performer?.birthdate,
    country: performer?.country,
    aliases: performer?.aliases,
  };
  const {
    profile: detail,
    loading: detailLoading,
    localId,
    missing,
  } = useEntityProfile<PerformerLoaded>({
    endpoint,
    wantedId: performerStashId || null,
    seed,
    version: importVersion,
    loadLocal: async (target, id) => {
      // A card carries the local id when it already knows it; resolve the
      // link only for a direct link or a card that was drawn source-only.
      const known = (pageState.performerGroup as PerformerGroup | null)
        ?.performer?.localId;
      let localId = known || "";
      if (!localId) {
        const linked = await loadLinkedPerformers([target]);
        localId = linked.find((entry) => entry.stashId === id)?.localId ?? "";
      }
      if (!localId) return null;
      const data = await pageActions().callGQL<{
        findPerformer?: Record<string, unknown> | null;
      }>(
        "query($id:ID!){findPerformer(id:$id){id image_path gender birthdate" +
          " country alias_list ethnicity hair_color eye_color height_cm" +
          " measurements fake_tits career_start career_end" +
          " stash_ids{endpoint stash_id}}}",
        { id: localId }
      );
      const found = data?.findPerformer;
      if (!found) return null;
      return {
        profile: {
          ...(found as PerformerDetail),
          image: String(found.image_path ?? ""),
          stashIds: stashLinks(found.stash_ids),
        },
        localId: String(localId),
      };
    },
    loadBox: (target, id) =>
      boxPerformerProfile(target, id).then((profile) =>
        profile ? performerFromBox(profile) : null
      ),
  });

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
          pageState.performerGroup = {
            performer: {
              stashId: wantedId,
              localId: local?.localId ?? "",
              name: local?.name ?? "",
              image: local?.image ?? null,
            },
            items: [],
            newest: "",
          } as PerformerGroup;
          pageActions().render();
        })
        .catch(() => undefined);
    performerRow(endpoint, wantedId)
      .then((row) => {
        if (!live) return;
        if (!row) return linkedGroup();
        pageState.performerGroup = groupFromRow(row, wantedId);
        pageActions().render();
      })
      .catch(() => {
        if (live) void linkedGroup();
      });
    return () => {
      live = false;
    };
  }, [group, wantedId, endpoint]);

  // Neither the library nor the source has this performer: nothing to open.
  React.useEffect(() => {
    if (missing) pageActions().entityNotFound?.("performer");
  }, [missing]);

  // The list is the performer's works as this plugin already knows them; see
  // `useEntityWorks`.
  const stashId = performerStashId;
  // The state lives on the local record, so a source-only performer has none.
  const entityState = useEntityState("performer", localId ?? null);
  const filters = usePanelFilters();
  const activeTab =
    pageState.performerTab === "recent"
      ? "recent"
      : pageState.performerTab === "discover"
        ? "discover"
        : pageState.performerTab === "costars"
          ? "costars"
          : "scenes";
  // The recent tab is the subscription window's read, not a slice of the
  // works list: same performer, same filters, one `since` apart.
  const since = subscriptionSince();
  // A local performer may be linked to more than one source id; the list is
  // their union, the way the injected tab already reads it.
  const worksStashIds = stashIdsOn(detail?.stashIds, endpoint);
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
  // The discover tab: the same lists walked on the source, so a scene the
  // library lacks can be fetched rather than only read from the catalog.
  const discoverState = useEntityDiscover({
    endpoint,
    entity: "performer",
    target: stashId,
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "discover",
  });
  const discoverTarget = {
    endpoint,
    entityType: "performer" as const,
    stashIds: worksStashIds,
  };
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
  // An address with neither an id nor a group names no performer; the page
  // sends such an address to its root before this view renders.
  if (!group && !wantedId) return null;
  // The source comes from the address or the settings; wait for it instead
  // of looking the performer up on an empty endpoint.
  if (!sourceReady) return <StatePanel kind="loading" />;
  if (!endpoint) {
    return <StatePanel kind="error" message={noBoxText()} />;
  }
  if (!group || !performer) {
    return <StatePanel kind="loading" />;
  }

  // The sources this performer is linked to, and the page-level switch
  // between them. A source-only performer has just the one.
  const sourceLinks = (detail?.stashIds ?? []).filter(
    (link) => link?.endpoint && link?.stash_id
  );
  const resolvedLinks = sourceLinks.length
    ? sourceLinks
    : endpoint && performer?.stashId
      ? [{ endpoint, stash_id: String(performer.stashId) }]
      : [];

  return (
    <PerformerPage
      loading={detailLoading}
      sourceOnly={!localId}
      sourceMarker={<SourceCloud />}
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
            name={detail?.name ?? undefined}
            onImported={() => setImportVersion((value) => value + 1)}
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
          : (detail?.stashIds?.length
              ? detail.stashIds
              : [{ endpoint, stash_id: performer.stashId }]
            ).map((id) => ({
              endpoint: String(id.endpoint),
              stash_id: String(id.stash_id),
              name: id.name ?? boxNameForEndpoint(String(id.endpoint)),
            })),
      }}
    >
      {entityState.state === "ignored" ? (
        <IgnoredNotice onRestore={() => entityState.set(null)} />
      ) : (
        <EntityWorksTabs
          id="sdl-performer-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchPerfTab?.(key);
          }}
          recentLabel={t("sdl.entities.tab.recent")}
          works={worksState}
          recent={recentState}
          discover={discoverState}
          discoverExtra={
            <DiscoverExtra target={discoverTarget} read={discoverState} />
          }
          discoverStatus={<DiscoverStatus read={discoverState} />}
          coStars={coStarsState}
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

/** The box links a local record carries, in the page's link shape. */
function stashLinks(raw: unknown): StashID[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (id): id is Record<string, unknown> =>
        !!id && !!id.endpoint && !!id.stash_id
    )
    .map((id) => ({
      endpoint: String(id.endpoint),
      stash_id: String(id.stash_id),
      name: boxNameForEndpoint(String(id.endpoint)),
    }));
}

/** The source's performer profile in the header's record shape. */
function performerFromBox(profile: {
  name?: string;
  image?: string;
  gender?: string;
  birth_date?: string;
  country?: string;
  aliases?: string[];
  ethnicity?: string;
  hair_color?: string;
  eye_color?: string;
  height?: number;
  band_size?: number;
  cup_size?: string;
  waist_size?: number;
  hip_size?: number;
  breast_type?: string;
  tattoos?: Array<{ location?: string; description?: string }>;
  piercings?: Array<{ location?: string; description?: string }>;
  career_start_year?: number | null;
  career_end_year?: number | null;
}): PerformerLoaded {
  return {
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
  };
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
