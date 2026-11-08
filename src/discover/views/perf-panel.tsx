/**
 * One performer's page.
 *
 * Cards used to open a floating panel; v20 opens the full page instead, so a
 * performer can be linked, reloaded and gone back to like any other view.
 */
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { React } from "@/ui/react";
import { boxWebBase, brandName } from "../bridge";
import { pageActions } from "../context";
import { loadLinkedPerformers } from "../data/source";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpPrefs, pageState as state, toNum } from "../state";
import { faArrowLeft, faArrowUpRightFromSquare, Icon } from "@/native/stash";
import { filterItems, sortItems } from "../ui/dom";
import { Pager, PagerIndex } from "../ui/pager";
import { StateBox } from "../ui/status";
import { PerfHead, type PerformerDetail } from "./perf-head";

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
  openPerfFilter({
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
  });
}

/** The box link every panel row carries. */
function BoxLink(props: { endpoint: string; href: string }): unknown {
  return (
    <a
      className="btn btn-outline-secondary"
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {brandName(props.endpoint)}
      <Icon icon={faArrowUpRightFromSquare} />
    </a>
  );
}

/** Opens the performer filter view, remembering where the reader came from. */
export function openPerfFilter(group: unknown): void {
  state.perfGroup = group;
  state.perfFrom = state.view || "performers";
  pageActions().switchView("perfFilter");
}

function BackButton(props: { title: string; onClick: () => void }): unknown {
  return (
    <button
      type="button"
      className="sdr-dp-extbtn"
      title={props.title}
      aria-label={props.title}
      onClick={props.onClick}
    >
      <Icon icon={faArrowLeft} />
    </button>
  );
}

export function PerfFilterView(): unknown {
  const group = state.perfGroup as PerfGroup | null;
  const source = currentSource();
  const wantedId = state.perfId;
  const performer = group?.performer;
  const localId = performer?.localId;
  const [detail, setDetail] = React.useState<PerformerDetail | null>(null);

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
    if (!localId) return;
    let live = true;
    // Local performer detail fill: gender, age, aliases, country flag.
    pageActions()
      .callGQL<{ findPerformer?: Record<string, unknown> | null }>(
        "query($id:ID!){findPerformer(id:$id){id gender birthdate country alias_list}}",
        { id: localId }
      )
      .then((data) => {
        if (live && data?.findPerformer) {
          setDetail(data.findPerformer as PerformerDetail);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [localId]);

  if (!group || !source || !performer) {
    return wantedId ? (
      <StateBox kind="loading" />
    ) : (
      <StateBox kind="empty" message={t("dp.panel.openFromPerformer")} />
    );
  }
  const endpoint = source.endpoint;

  return (
    <>
      <PerfHead
        className="has-back"
        name={performer.name}
        image={performer.image}
        stashId={performer.stashId}
        endpoint={endpoint}
        stat={t("dp.panel.newStat", {
          n: group.items.length,
          date: group.newest || "—",
        })}
        detail={detail}
      >
        <BackButton
          title={t("dp.panel.backToList")}
          onClick={() => {
            pageActions().switchView(state.perfFrom || "performers");
          }}
        />
      </PerfHead>

      <div className="sdr-dp-pfactions">
        <button
          type="button"
          className="btn btn-outline-secondary"
          title={t("dp.panel.discoverTabTitle")}
          onClick={() => {
            try {
              sessionStorage.setItem(
                "SDR:dp:openTab",
                String(performer.localId)
              );
            } catch {
              /* the tab still opens, just not on Discover */
            }
            window.location.assign(appUrl(`/performers/${performer.localId}`));
          }}
        >
          {t("dp.panel.discoverTab")}
        </button>
        <BoxLink
          endpoint={endpoint}
          href={`${boxWebBase(endpoint)}/performers/${performer.stashId}`}
        />
      </div>

      <FilterScenes items={group.items} />
    </>
  );
}

/** The paginated scene list both filter views end with. */
function FilterScenes(props: { items: SceneItemLike[] }): unknown {
  const all = sortItems(
    filterItems(props.items, state.search),
    state.sort || "date-desc"
  );
  const perPage = toNum(dpPrefs().perPage, 24);
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const start = (state.page - 1) * perPage;
  return (
    <>
      <PagerIndex total={all.length} perPage={perPage} />
      <SceneGrid
        items={all.slice(start, start + perPage) as unknown as SceneItem[]}
        options={{}}
      />
      <Pager total={all.length} perPage={perPage} />
    </>
  );
}

/** Mounts the performer filter view into `container`. */

/** The modal is rendered by the page; this is the portal-less entry tests use. */
