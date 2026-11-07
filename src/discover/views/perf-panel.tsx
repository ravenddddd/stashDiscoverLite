/**
 * The performer panel: the floating performer modal and the two full-page
 * filter views (performer and studio) that the cards open into.
 *
 * All three are the same head plus an action row plus a scene list; the modal
 * adds an overlay, a back-button layer and an Escape handler, and the filter
 * views add a back button to the view they came from.
 */
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { React } from "@/ui/react";
import {
  bindOverlayClose,
  boxPerfDetail,
  boxTimeout,
  boxWebBase,
  brandName,
  callBoxSceneList,
  guardScrollChain,
  holdBackButton,
  releaseBackButton,
} from "../bridge";
import { pageActions } from "../context";
import { shapeBoxItem } from "../data/box";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { followHas, followToggle } from "../stores";
import { dpPrefs, pageState as state, notifyPage, toNum } from "../state";
import { dpBadgePos, dpDurBadge, dpStudioBadge } from "../ui/badges";
import { filterItems, icons as I, sortItems } from "../ui/dom";
import { Pager } from "../ui/pager";
import { StaticMarkup } from "../ui/raw";
import { StateBox } from "../ui/status";
import { coStat } from "./overview";
import { PerfHead, type PerformerDetail } from "./perf-head";
import { perfIgnoreButton } from "./perf-ignore";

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

export interface PerfModalPayload extends PanelPerformer {
  src: "co" | "hot";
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

interface StudioGroup {
  studio: {
    name?: string;
    image?: string;
    stashId?: string;
    localId?: string | null;
  };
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

export function closePerfModal(): void {
  if (!state.perfModal) return;
  state.perfModal = null;
  notifyPage();
}

/** The floating performer modal. */
export function openPerfModal(payload: PerfModalPayload): void {
  if (!currentSource()) return;
  state.perfModal = payload;
  notifyPage();
}

/**
 * The main bundle's ban button, mounted into a placeholder.
 *
 * It owns a two-click confirmation and is built by the main bundle, so React
 * only gives it a node to live in. `after` is read through a ref: a new
 * closure on every render must not remount the button.
 */
function IgnoreButton(props: {
  endpoint: string;
  performer: PanelPerformer;
  after?: () => void;
}): unknown {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const after = React.useRef(props.after);
  after.current = props.after;
  const name = props.performer.name || "";
  const stashId = props.performer.stashId;
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const button = perfIgnoreButton(props.endpoint, props.performer, () =>
      after.current?.()
    );
    if (button) node.appendChild(button);
    return () => {
      if (button) button.remove();
    };
    // The payload is the identity of the record the button acts on.
  }, [props.endpoint, stashId, name]);
  return <span style={{ display: "contents" }} ref={ref} />;
}

/** The box link every panel row carries. */
function BoxLink(props: { endpoint: string; href: string }): unknown {
  return (
    <a
      className="sdr-dp-btn"
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {brandName(props.endpoint)}
      <StaticMarkup html={I.ext} />
    </a>
  );
}

function ModalSceneList(props: {
  payload: PerfModalPayload;
  endpoint: string;
  apiKey: string;
  sourceName?: string;
}): unknown {
  const payload = props.payload;
  const coStarItems =
    payload.src === "co" && payload.items?.length
      ? (payload.items.slice(0, 6) as unknown as SceneItem[])
      : null;
  const [scenes, setScenes] = React.useState<SceneItem[] | null>(coStarItems);
  const [empty, setEmpty] = React.useState(false);

  React.useEffect(() => {
    if (coStarItems) return;
    let live = true;
    callBoxSceneList(
      { endpoint: props.endpoint, api_key: props.apiKey },
      {
        performers: { value: [payload.stashId], modifier: "INCLUDES" },
        sort: "DATE",
        direction: "DESC",
        per_page: 6,
      },
      boxTimeout()
    )
      .then((result) => {
        if (!live) return;
        const rows = (result?.scenes || []) as unknown[];
        if (!rows.length) {
          setEmpty(true);
          return;
        }
        const source = {
          name: props.sourceName,
          endpoint: props.endpoint,
          apiKey: props.apiKey,
          host: "",
        };
        setScenes(
          rows.map((scene) =>
            shapeBoxItem(source, scene)
          ) as unknown as SceneItem[]
        );
      })
      .catch(() => {
        if (live) setEmpty(true);
      });
    return () => {
      live = false;
    };
  }, [coStarItems, payload.stashId, props.endpoint, props.apiKey]);

  if (empty) {
    return <StateBox kind="empty" message={t("dp.panel.noScenes")} />;
  }
  if (!scenes) return <StateBox kind="loading" />;
  return <SceneGrid items={scenes} options={{}} />;
}

export function PerfModal(props: { payload: PerfModalPayload }): unknown {
  const payload = props.payload;
  const source = currentSource();
  const overlay = React.useRef<HTMLDivElement | null>(null);
  const [detail, setDetail] = React.useState<PerformerDetail | null>(null);
  const endpoint = source?.endpoint || "";
  const apiKey = source?.apiKey || "";
  const backId = React.useRef(0);

  React.useLayoutEffect(() => {
    const node = overlay.current;
    if (!node) return undefined;
    bindOverlayClose(node, closePerfModal);
    guardScrollChain(node);
    return () => {
      /* the overlay goes with the component */
    };
  }, []);

  React.useLayoutEffect(() => {
    backId.current = holdBackButton(closePerfModal);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePerfModal();
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      if (backId.current) releaseBackButton(backId.current);
      document.removeEventListener("keydown", onEscape);
    };
  }, []);

  React.useEffect(() => {
    if (!endpoint) return;
    let live = true;
    // The profile also feeds the import dialog, so one request serves both.
    boxPerfDetail(endpoint, apiKey, payload.stashId, boxTimeout())
      .then((profile) => {
        if (live && profile) setDetail(profile as PerformerDetail);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [endpoint, apiKey, payload.stashId]);

  if (!source) return null;
  const stat =
    payload.src === "co"
      ? coStat(payload)
      : t("dp.panel.rankStat", {
          rank: payload.rank || "?",
          n: payload.sceneCount || 0,
        });
  const scenes = (
    <div
      className="sdr-dp-modal-scenes"
      data-csize={String(state.csize)}
      data-studio-badge={dpStudioBadge()}
      data-dur-badge={dpDurBadge()}
      data-badge-pos={dpBadgePos()}
    >
      <h4 className="sdr-dp-pfsect">{t("dp.panel.relatedScenes")}</h4>
      <div>
        <ModalSceneList
          payload={payload}
          endpoint={endpoint}
          apiKey={apiKey}
          sourceName={source.name}
        />
      </div>
    </div>
  );

  return (
    <div className="sdr-dp-modal-overlay" ref={overlay}>
      <div className="sdr-dp-modal">
        <button
          type="button"
          className="sdr-dp-modal-close"
          onClick={closePerfModal}
        >
          ×
        </button>
        <div className="sdr-dp-modal-body">
          <PerfHead
            name={payload.name}
            image={payload.image}
            stashId={payload.stashId}
            endpoint={endpoint}
            modal
            stat={stat}
            detail={detail}
            pager
          />
          <div className="sdr-dp-pfactions">
            <BoxLink
              endpoint={endpoint}
              href={`${boxWebBase(endpoint)}/performers/${payload.stashId}`}
            />
            {/* Destructive action last: it is the only one that changes a
                record. */}
            <IgnoreButton
              endpoint={endpoint}
              performer={payload}
              after={closePerfModal}
            />
          </div>
          {scenes}
        </div>
      </div>
    </div>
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
      <StaticMarkup html={I.back} />
    </button>
  );
}

export function PerfFilterView(): unknown {
  const group = state.perfGroup as PerfGroup | null;
  const source = currentSource();
  const performer = group?.performer;
  const localId = performer?.localId;
  const [detail, setDetail] = React.useState<PerformerDetail | null>(null);
  const [followed, setFollowed] = React.useState(
    () => !!performer && followHas(performer.stashId)
  );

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
    return <StateBox kind="empty" message={t("dp.panel.openFromPerformer")} />;
  }
  const endpoint = source.endpoint;
  const ignored = pageActions().isPerformerIgnored(endpoint, performer.stashId);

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
          className={`sdr-dp-btn${followed ? " loved" : ""}`}
          onClick={() => {
            setFollowed(
              followToggle({
                stashId: performer.stashId,
                endpoint,
                name: performer.name,
                image: performer.image,
                localId: performer.localId,
              })
            );
          }}
        >
          {/* The heart is its own span so it can be a size larger and tinted. */}
          <span className="sdr-dp-heart">{followed ? "♥" : "♡"}</span>
          <span>{t(followed ? "dp.panel.following" : "dp.panel.follow")}</span>
        </button>
        <button
          type="button"
          className="sdr-dp-btn"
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
        <IgnoreButton
          endpoint={endpoint}
          performer={performer}
          after={() => pageActions().render()}
        />
      </div>

      {/* A performer reached from the follow view may already be ignored; the
          list would be empty, so offer the way back instead. */}
      {ignored ? (
        <div className="sdr-dp-ignbox">
          <div className="sdr-dp-ignbox-text">{t("dp.ignored.perfHidden")}</div>
          <button
            type="button"
            className="sdr-dp-btn primary"
            onClick={() => {
              const result = pageActions().restoreIgnore(
                "performers",
                `${String(endpoint).toLowerCase()}:${String(
                  performer.stashId
                ).toLowerCase()}`
              );
              if (!result) {
                pageActions().toast(t("dp.panel.restoreFailed"), {
                  duration: 6000,
                });
                return;
              }
              try {
                window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
              } catch {
                /* the list below simply stays hidden */
              }
            }}
          >
            {t("dp.ignored.restore")}
          </button>
        </div>
      ) : (
        <FilterScenes items={group.items} />
      )}
    </>
  );
}

export function StudioFilterView(): unknown {
  const group = state.studioGroup as StudioGroup | null;
  const source = currentSource();
  if (!group || !source) {
    return <StateBox kind="empty" message={t("dp.panel.openFromStudio")} />;
  }
  const endpoint = source.endpoint;
  const studio = group.studio || {};

  return (
    <>
      <div className="sdr-dp-pfhead has-back">
        <StudioPicture name={studio.name} image={studio.image} />
        <div className="sdr-dp-pfinfo">
          <div className="sdr-dp-pfname">{studio.name || ""}</div>
          <div className="sdr-dp-pfmeta">
            {t("dp.panel.newStatFav", {
              n: group.items.length,
              date: group.newest || "—",
            })}
          </div>
        </div>
        <BackButton
          title={t("dp.panel.backToStudios")}
          onClick={() => pageActions().switchView("studios")}
        />
      </div>

      <div className="sdr-dp-pfactions">
        {studio.localId ? (
          <button
            type="button"
            className="sdr-dp-btn"
            onClick={() => {
              window.location.assign(appUrl(`/studios/${studio.localId}`));
            }}
          >
            {t("dp.panel.studioPage")}
          </button>
        ) : null}
        <BoxLink
          endpoint={endpoint}
          href={`${boxWebBase(endpoint)}/studios/${studio.stashId}`}
        />
      </div>

      <FilterScenes items={group.items} />
    </>
  );
}

/**
 * The studio logo: `contain` keeps a wide logo uncropped, and the blurred copy
 * behind it fills the frame. Both come from the same source.
 */
function StudioPicture(props: { name?: string; image?: string }): unknown {
  const [src, setSrc] = React.useState(props.image || "");
  return (
    <div
      className="sdr-dp-studiopic"
      style={{ "--sdr-studio-bg": `url("${src.replace(/"/g, "%22")}")` }}
    >
      <img
        className="sdr-dp-pfavatar sdr-dp-pfavatar--studio"
        alt={props.name || ""}
        src={src}
        onError={() => setSrc("")}
      />
    </div>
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
      <SceneGrid
        items={all.slice(start, start + perPage) as unknown as SceneItem[]}
        options={{}}
      />
      {all.length && totalPages > 1 ? (
        <Pager total={all.length} totalPages={totalPages} perPage={perPage} />
      ) : null}
    </>
  );
}

/** Mounts the performer filter view into `container`. */

/** Mounts the studio filter view into `container`. */

/** The modal is rendered by the page; this is the portal-less entry tests use. */
