/**
 * One performer's page.
 *
 * Cards used to open a floating panel; v20 opens the full page instead, so a
 * performer can be linked, reloaded and gone back to like any other view.
 */
import { boxPerformerProfile, catalogScenes } from "@/api/catalog";
import {
  readPluginSettings,
  settingFlag,
  writePluginSetting,
} from "@/config/plugin-settings";
import { catalogSceneItem } from "../data/catalog";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { brandNameForEndpoint } from "@/lib/brand";
import { pageActions } from "../context";
import { loadLinkedPerformers } from "../data/source";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { Badge, FormattedMessage, Tab, Tabs } from "@/native/stash";
import { dpPrefs, pageState as state, toNum } from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneGrid, SceneList } from "@/ui/scene-list";
import { layoutCardGrid } from "@/ui/card-grid";
import { StateBox } from "../ui/status";
import type { PerformerDetail } from "@/native/PerformerPage";
import { PerformerPage } from "@/native/PerformerPage";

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
  src: "co" | "hot";
  /** The source the performer's id belongs to; ids are per source. */
  endpoint?: string;
  scenes?: number;
  items?: unknown[];
  coWith?: Array<{ name: string }>;
  rank?: number;
  sceneCount?: number;
}

interface SceneItemLike {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    title?: string | null;
    code?: string | null;
    details?: string | null;
    studio?: { name?: string | null } | null;
    performers?: Array<{
      performer?: { name?: string | null } | null;
    } | null> | null;
    tags?: Array<{ name?: string | null } | null> | null;
  };
  [key: string]: unknown;
}

interface PerfGroup {
  performer: PanelPerformer;
  items: SceneItemLike[];
  newest?: string;
}

/** The source the page's datasets were built from. */
function currentSource():
  | { endpoint: string; apiKey?: string; name?: string }
  | undefined {
  const latest = state.d.latest as
    | { source: { endpoint: string; apiKey?: string; name?: string } }
    | undefined;
  return latest?.source;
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
        localId: null,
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
export function openPerfFilter(group: unknown): void {
  // A card that counted new releases lands on those: the recent tab.
  const items = (group as PerfGroup | null)?.items;
  openPerfFilterGroup(
    group,
    Array.isArray(items) && items.length ? "recent" : null
  );
}

function openPerfFilterGroup(group: unknown, tab: string | null): void {
  state.perfGroup = group;
  state.perfFrom = state.view || "performers";
  state.perfTab = tab;
  pageActions().switchView("perfFilter");
}

export function PerfFilterView(): unknown {
  const group = state.perfGroup as PerfGroup | null;
  const source = currentSource();
  const wantedId = state.perfId;
  const performer = group?.performer;
  const localId = performer?.localId;
  const [detail, setDetail] = React.useState<PerformerDetail | null>(null);
  // The header paints immediately from what the card carried; the source's
  // fuller profile arrives a moment later and fills the fields in place.
  const [detailLoading, setDetailLoading] = React.useState(true);

  // A deep link names the performer, not the group: resolve it from the
  // window's dataset, or build a head-only group from the linked library.
  React.useEffect(() => {
    if (group || !wantedId) return;
    const data = state.d.latest as { actorsWithNew?: PerfGroup[] } | null;
    if (!data) {
      pageActions().ensureData(["latest"]);
      return;
    }
    const found = (data.actorsWithNew ?? []).find(
      (entry) => entry.performer?.stashId === wantedId
    );
    if (found) {
      state.perfGroup = found;
      pageActions().render();
      return;
    }
    let live = true;
    const endpoint = source?.endpoint;
    if (!endpoint) return;
    loadLinkedPerformers([endpoint], pageActions().callGQL)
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
    return () => {
      live = false;
    };
  }, [group, wantedId, state.d.latest, source?.endpoint]);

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
            setDetail({
              ...(found as PerformerDetail),
              image: String(found.image_path ?? ""),
            });
          }
        })
        .catch(() => undefined)
        .finally(done);
    } else {
      // Not in the library: ask the source for the full record. The server
      // keeps it for a week, so this is one request per performer, not per
      // visit.
      boxPerformerProfile(
        String(state.perfEndpoint || source?.endpoint || ""),
        String(performer?.stashId ?? "")
      )
        .then((profile) => {
          if (!live || !profile) return;
          setDetail({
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
          });
        })
        .catch(() => undefined)
        .finally(done);
    }
    return () => {
      live = false;
    };
  }, [localId, state.perfEndpoint, source?.endpoint, performer?.stashId]);

  // The list is the performer's works as this plugin already knows them: a
  // local read, no source request. Discover is "missing only" everywhere, and
  // the unreleased rows follow the page's includeUpcoming setting (the
  // toolbar's switch toggles that setting, the same one the lists use).
  const endpoint = String(state.perfEndpoint || source?.endpoint || "");
  const stashId = String(performer?.stashId ?? "");
  const [works, setWorks] = React.useState<SceneItemLike[] | null>(null);
  const [includeUpcoming, setIncludeUpcoming] = React.useState(false);
  const [settingsLoaded, setSettingsLoaded] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((settings) => {
        if (live) setIncludeUpcoming(settingFlag(settings.includeUpcoming));
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setSettingsLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  React.useEffect(() => {
    if (!endpoint || !stashId || !settingsLoaded) return;
    let live = true;
    catalogScenes({
      endpoint,
      performer: stashId,
      missingOnly: true,
      releasedOnly: !includeUpcoming,
      limit: 0,
    })
      .then((result) => {
        if (!live || !result) return;
        const box = {
          endpoint,
          name: brandNameForEndpoint(endpoint),
          apiKey: "",
        };
        setWorks(
          (result?.scenes ?? []).map(
            (row) => catalogSceneItem(box, row) as unknown as SceneItemLike
          )
        );
      })
      .catch(() => {
        if (live) setWorks([]);
      });
    return () => {
      live = false;
    };
  }, [endpoint, stashId, includeUpcoming, settingsLoaded]);

  const toggleReleased = (releasedOnly: boolean): void => {
    setIncludeUpcoming(!releasedOnly);
    void writePluginSetting("includeUpcoming", !releasedOnly).catch(
      () => undefined
    );
  };

  if (!group || !source || !performer) {
    return wantedId ? (
      <StateBox kind="loading" />
    ) : (
      <StateBox kind="empty" message={t("dp.panel.openFromPerformer")} />
    );
  }
  // The recent tab is the subscription window applied to this performer's
  // works: the same scenes the dashboards counted as new. It is a slice of
  // what the local catalog holds, so a performer who is not followed can
  // still show some (and only some) of their latest.
  const activeTab = state.perfTab === "recent" ? "recent" : "scenes";
  const since = (state.d.latest as { since?: string | null } | undefined)
    ?.since;
  const recent = recentWorks(works, since);
  const changeTab = (key: string | null): void => {
    if (!key) return;
    pageActions().switchPerfTab?.(key);
  };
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
  return (
    <PerformerPage
      loading={detailLoading}
      profile={{
        name: performer.name || detail?.name || undefined,
        image: performer.image || detail?.image || undefined,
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
              name: brandNameForEndpoint(String(id.endpoint)),
            })),
      }}
    >
      {/* react-bootstrap's own tabs (`PerformerTabs`): ids, aria, href and
          the click handling come from it. The title is Stash's
          `TabTitleCounter` shape — message plus a pill badge. A pane is
          mounted only while it is shown (`mountOnEnter`/`unmountOnExit`), so
          the card grid underneath lays itself out again whenever the reader
          comes back to it. */}
      <Tabs
        id="sdr-perf-tabs"
        activeKey={activeTab}
        onSelect={changeTab}
        mountOnEnter
        unmountOnExit
      >
        <Tab eventKey="recent" title={tabTitle(t("dp.perf.recent"), recent)}>
          {recent ? (
            <FilterScenes
              items={recent}
              releasedOnly={!includeUpcoming}
              onReleasedOnly={toggleReleased}
            />
          ) : (
            <StateBox kind="loading" />
          )}
        </Tab>
        <Tab
          eventKey="scenes"
          title={tabTitle(<FormattedMessage id="scenes" />, works)}
        >
          {works ? (
            <FilterScenes
              items={works}
              releasedOnly={!includeUpcoming}
              onReleasedOnly={toggleReleased}
            />
          ) : (
            <StateBox kind="loading" />
          )}
        </Tab>
      </Tabs>
    </PerformerPage>
  );
}

/**
 * The works released inside the subscription window, newest first is the
 * list's own sort. `since` is the same cutoff the "subscribed recent" view
 * reads with, so the two always agree.
 */
function recentWorks(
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

/** Page number in the address, the way Stash's list filters keep it. */
function pageFromUrl(): number {
  try {
    const value = Number(
      new URLSearchParams(window.location.search).get("page")
    );
    return Number.isFinite(value) && value > 1 ? Math.floor(value) : 1;
  } catch {
    return 1;
  }
}

function writePageToUrl(page: number): void {
  try {
    const url = new URL(window.location.href);
    if (page > 1) url.searchParams.set("page", String(page));
    else url.searchParams.delete("page");
    // `replace`, not `push`: the back button should leave the page, not step
    // through its pages (Stash's list filters do the same).
    window.history.replaceState({}, "", url.toString());
  } catch {
    /* a blocked history write only loses the address */
  }
}

/** The paginated scene list both filter views end with. */
function FilterScenes(props: {
  items: SceneItemLike[];
  releasedOnly: boolean;
  onReleasedOnly(releasedOnly: boolean): void;
}): unknown {
  const [search, setSearch] = React.useState("");
  const [sortDirection, setSortDirection] = React.useState<"asc" | "desc">(
    "desc"
  );
  const [perPage, setPerPage] = React.useState(() =>
    toNum(dpPrefs().perPage, 24)
  );
  const [zoom, setZoom] = React.useState(1);
  const [page, setPage] = React.useState(pageFromUrl);

  const all = sortItems(
    filterItems(props.items, search),
    sortDirection === "asc" ? "date-asc" : "date-desc"
  );
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * perPage;
  const slice = all.slice(start, start + perPage);

  // The native card width is written by the same pass the injected tab uses
  // (`layoutCardGrid`); run it when the slice or the zoom changes, and after a
  // resize.
  React.useLayoutEffect(() => {
    layoutCardGrid();
  }, [slice, zoom]);
  React.useEffect(() => {
    const relayout = () => layoutCardGrid();
    window.addEventListener("resize", relayout);
    return () => window.removeEventListener("resize", relayout);
  }, []);

  const changePage = (next: number): void => {
    setPage(next);
    writePageToUrl(next);
  };

  return (
    <SceneList
      toolbar={
        <FilteredToolbar
          search={search}
          onSearch={(value) => {
            setSearch(value);
            setPage(1);
          }}
          sortDirection={sortDirection}
          onSortDirection={setSortDirection}
          perPage={perPage}
          onPerPage={(size) => {
            setPerPage(size);
            setPage(1);
          }}
          zoom={zoom}
          onZoom={setZoom}
          releasedOnly={props.releasedOnly}
          onReleasedOnly={props.onReleasedOnly}
        />
      }
      index={
        <PaginationIndex
          itemsPerPage={perPage}
          currentPage={current}
          totalItems={all.length}
        />
      }
      pager={
        all.length > perPage ? (
          <div className="sdr-pager">
            <Pagination
              itemsPerPage={perPage}
              currentPage={current}
              totalItems={all.length}
              onChangePage={changePage}
              pagePopupPlacement="top"
            />
          </div>
        ) : null
      }
    >
      <SceneGrid zoom={zoom} className="sdr-native-grid">
        {slice.map((item, index) => (
          <DiscoverSceneCard
            key={`${String((item as { endpoint?: string }).endpoint)}:${String(
              (item as { scene?: { id?: string | number } }).scene?.id ?? index
            )}`}
            item={item as unknown as SceneItem}
            options={{}}
          />
        ))}
      </SceneGrid>
    </SceneList>
  );
}

/** Mounts the performer filter view into `container`. */

/** The modal is rendered by the page; this is the portal-less entry tests use. */
