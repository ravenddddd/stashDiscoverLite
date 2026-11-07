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
import {
  bindOverlayClose,
  boxPerfDetail,
  boxTimeout,
  boxWebBase,
  brandName,
  callBoxSceneList,
  guardScrollChain,
  holdBackButton,
  layoutCardGrid,
  releaseBackButton,
} from "../bridge";
import { pageActions } from "../context";
import { shapeBoxItem } from "../data/box";
import { emitUnread, followHas, followToggle } from "../stores";
import { dpPrefs, pageState as state, toNum } from "../state";
import { el, filterItems, icons as I, sortItems } from "../ui/dom";
import { type PagerContext, pagerBar } from "../ui/pager";
import { stateBox } from "../ui/status";
import { disposeReactWithin } from "../render/react-roots";
import { sceneGrid } from "../render/scene-grid";
import { buildAvatarPager, buildPerfHead, fillPerfDetail } from "./perf-head";
import { perfIgnoreButton } from "./perf-ignore";
import { coStat } from "./overview";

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

interface PerfModalPayload extends PanelPerformer {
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

let modal: HTMLElement | null = null;
let backButtonId = 0;

export function closePerfModal(): void {
  if (modal) {
    disposeReactWithin(modal);
    modal.remove();
    modal = null;
  }
  if (backButtonId) {
    releaseBackButton(backButtonId);
    backButtonId = 0;
  }
}

function pagerContext(): PagerContext {
  return {
    page: () => state.page,
    setPage: (next) => {
      state.page = next;
    },
    render: () => pageActions().render(),
    refresh: () => pageActions().refresh(),
  };
}

/** The floating performer modal. */
export function openPerfModal(payload: PerfModalPayload): void {
  closePerfModal();
  const latest = state.d.latest as
    | { source: { endpoint: string; apiKey?: string; name?: string } }
    | undefined;
  if (!latest) return;
  const endpoint = latest.source.endpoint;
  const apiKey = latest.source.apiKey || "";

  const overlay = el("div", "sdr-dp-modal-overlay");
  bindOverlayClose(overlay, closePerfModal);
  const box = el("div", "sdr-dp-modal");
  const close = el(
    "button",
    "sdr-dp-modal-close",
    "&times;"
  ) as HTMLButtonElement;
  close.type = "button";
  close.addEventListener("click", closePerfModal);
  box.appendChild(close);
  // The body scrolls inside a nested container so the close button stays put.
  const body = el("div", "sdr-dp-modal-body");
  box.appendChild(body);
  guardScrollChain(overlay);

  const stat =
    payload.src === "co"
      ? coStat(payload)
      : t("dp.panel.rankStat", {
          rank: payload.rank || "?",
          n: payload.sceneCount || 0,
        });
  const head = buildPerfHead({
    name: payload.name,
    image: payload.image,
    stashId: payload.stashId,
    endpoint,
    modal: true,
    stat,
  });
  body.appendChild(head.head);

  const actions = el("div", "sdr-dp-pfactions");
  let avatarPager = { urls: [] as string[], idx: 0 };
  const onBox = el(
    "a",
    "sdr-dp-btn",
    `${brandName(endpoint)}${I.ext}`
  ) as HTMLAnchorElement;
  onBox.href = `${boxWebBase(endpoint)}/performers/${payload.stashId}`;
  onBox.target = "_blank";
  onBox.rel = "noopener noreferrer";
  actions.appendChild(onBox);
  // Destructive action last: it is the only one that changes a record.
  const ignore = perfIgnoreButton(endpoint, payload, closePerfModal);
  if (ignore) actions.appendChild(ignore);
  body.appendChild(actions);

  const scenes = el("div", "sdr-dp-modal-scenes");
  // The modal is outside .sdr-dp-page, so it carries its own card-size and badge
  // attributes.
  scenes.setAttribute("data-csize", String(state.csize));
  pageActions().applyBadgePrefs([scenes]);
  scenes.appendChild(el("h4", "sdr-dp-pfsect", t("dp.panel.relatedScenes")));
  const sceneBody = el("div");
  scenes.appendChild(sceneBody);
  body.appendChild(scenes);

  overlay.appendChild(box);
  document.body.appendChild(overlay);
  modal = overlay;
  backButtonId = holdBackButton(closePerfModal);
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    closePerfModal();
    document.removeEventListener("keydown", onEscape);
  };
  document.addEventListener("keydown", onEscape);

  // The profile also feeds the import dialog, so one request serves both.
  boxPerfDetail(endpoint, apiKey, payload.stashId, boxTimeout())
    .then((profile) => {
      if (!modal || !profile) return;
      fillPerfDetail(head, profile as never);
      const images =
        (profile.images as Array<{ url?: string }> | undefined) || [];
      if (images.length) avatarPager = buildAvatarPager(head, images);
    })
    .catch(() => undefined);
  void avatarPager;

  // A co-star card already carries its scenes; a trending card loads the newest.
  if (payload.src === "co" && payload.items?.length) {
    sceneBody.appendChild(
      sceneGrid(payload.items.slice(0, 6) as never, {})
    );
    layoutCardGrid();
    return;
  }
  sceneBody.appendChild(stateBox("loading"));
  callBoxSceneList(
    { endpoint, api_key: apiKey },
    {
      performers: { value: [payload.stashId], modifier: "INCLUDES" },
      sort: "DATE",
      direction: "DESC",
      per_page: 6,
    },
    boxTimeout()
  )
    .then((result) => {
      if (!modal) return;
      disposeReactWithin(sceneBody);
      sceneBody.innerHTML = "";
      const scenes = result?.scenes || [];
      if (!scenes.length) {
        sceneBody.appendChild(stateBox("empty", t("dp.panel.noScenes")));
        return;
      }
      const source = { name: latest.source.name, endpoint, apiKey, host: "" };
      sceneBody.appendChild(
        sceneGrid(
          scenes.map((scene) => shapeBoxItem(source, scene)) as never,
          {}
        )
      );
      layoutCardGrid();
    })
    .catch(() => {
      if (!modal) return;
      disposeReactWithin(sceneBody);
      sceneBody.innerHTML = "";
      sceneBody.appendChild(stateBox("empty", t("dp.panel.scenesFailed")));
    });
}

/** Opens the performer filter view, remembering where the reader came from. */
export function openPerfFilter(group: unknown): void {
  state.perfGroup = group;
  state.perfFrom = state.view || "performers";
  pageActions().switchView("perfFilter");
}

export function renderPerfFilter(content: HTMLElement): void {
  const group = state.perfGroup as PerfGroup | null;
  const latest = state.d.latest as
    | {
        source: { endpoint: string };
      }
    | undefined;
  if (!group || !latest) {
    content.appendChild(stateBox("empty", t("dp.panel.openFromPerformer")));
    return;
  }
  const performer = group.performer;
  const endpoint = latest.source.endpoint;
  const head = buildPerfHead({
    name: performer.name,
    image: performer.image,
    stashId: performer.stashId,
    endpoint,
    stat: t("dp.panel.newStat", {
      n: group.items.length,
      date: group.newest || "—",
    }),
  });
  const back = el("button", "sdr-dp-extbtn", I.back) as HTMLButtonElement;
  back.type = "button";
  back.title = t("dp.panel.backToList");
  back.setAttribute("aria-label", back.title);
  back.addEventListener("click", () => {
    pageActions().switchView(state.perfFrom || "performers");
  });
  head.head.appendChild(back);
  head.head.classList.add("has-back");
  content.appendChild(head.head);

  const actions = el("div", "sdr-dp-pfactions");
  // The heart is its own span so it can be a size larger and tinted.
  const heartHtml = (on: boolean) =>
    `<span class="sdr-dp-heart">${on ? "♥" : "♡"}</span><span>${t(
      on ? "dp.panel.following" : "dp.panel.follow"
    )}</span>`;
  const heart = el(
    "button",
    `sdr-dp-btn${followHas(performer.stashId) ? " loved" : ""}`,
    heartHtml(followHas(performer.stashId))
  ) as HTMLButtonElement;
  heart.type = "button";
  heart.addEventListener("click", () => {
    const on = followToggle({
      stashId: performer.stashId,
      endpoint,
      name: performer.name,
      image: performer.image,
      localId: performer.localId,
    });
    heart.className = `sdr-dp-btn${on ? " loved" : ""}`;
    heart.innerHTML = heartHtml(on);
    emitUnread();
  });
  actions.appendChild(heart);

  const tab = el(
    "button",
    "sdr-dp-btn",
    t("dp.panel.discoverTab")
  ) as HTMLButtonElement;
  tab.type = "button";
  tab.title = t("dp.panel.discoverTabTitle");
  tab.addEventListener("click", () => {
    try {
      sessionStorage.setItem("SDR:dp:openTab", String(performer.localId));
    } catch {
      /* the tab still opens, just not on Discover */
    }
    window.location.assign(appUrl(`/performers/${performer.localId}`));
  });
  actions.appendChild(tab);

  const onBox = el(
    "a",
    "sdr-dp-btn",
    `${brandName(endpoint)}${I.ext}`
  ) as HTMLAnchorElement;
  onBox.href = `${boxWebBase(endpoint)}/performers/${performer.stashId}`;
  onBox.target = "_blank";
  onBox.rel = "noopener noreferrer";
  onBox.title = t("dp.panel.openOnBox");
  actions.appendChild(onBox);
  const ignore = perfIgnoreButton(endpoint, performer, () => {
    pageActions().render();
  });
  if (ignore) actions.appendChild(ignore);
  content.appendChild(actions);

  // A performer reached from the follow view may already be ignored; the list
  // would be empty, so offer the way back instead.
  const ignored = pageActions().isPerformerIgnored(endpoint, performer.stashId);
  if (ignored) {
    const box = el("div", "sdr-dp-ignbox");
    box.appendChild(
      el("div", "sdr-dp-ignbox-text", t("dp.ignored.perfHidden"))
    );
    const restore = el(
      "button",
      "sdr-dp-btn primary",
      t("dp.ignored.restore")
    ) as HTMLButtonElement;
    restore.type = "button";
    restore.addEventListener("click", () => {
      const result = pageActions().restoreIgnore(
        "performers",
        `${String(endpoint).toLowerCase()}:${String(performer.stashId).toLowerCase()}`
      );
      if (!result) {
        pageActions().toast(t("dp.panel.restoreFailed"), { duration: 6000 });
        return;
      }
      try {
        window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
      } catch {
        /* the list below simply stays hidden */
      }
    });
    box.appendChild(restore);
    content.appendChild(box);
    layoutCardGrid();
    return;
  }

  // Local performer detail fill: gender, age, aliases, country flag.
  pageActions()
    .callGQL<{ findPerformer?: Record<string, unknown> | null }>(
      "query($id:ID!){findPerformer(id:$id){id gender birthdate country alias_list}}",
      { id: performer.localId }
    )
    .then((data) => {
      fillPerfDetail(head, data?.findPerformer as never);
    })
    .catch(() => undefined);

  renderFilterScenes(content, group.items, "perfFilter");
}

export function renderStudioFilter(content: HTMLElement): void {
  const group = state.studioGroup as StudioGroup | null;
  const studios = state.d.studios as
    | { source: { endpoint: string } }
    | undefined;
  if (!group || !studios) {
    content.appendChild(stateBox("empty", t("dp.panel.openFromStudio")));
    return;
  }
  const endpoint = studios.source.endpoint;
  const studio = group.studio || {};

  const head = el("div", "sdr-dp-pfhead has-back");
  // A square box: `contain` keeps a wide logo uncropped, and the blurred copy
  // behind it fills the frame. Both come from the same source.
  const picture = el("div", "sdr-dp-studiopic");
  const image = document.createElement("img");
  image.className = "sdr-dp-pfavatar sdr-dp-pfavatar--studio";
  image.alt = studio.name || "";
  const setPicture = (src: string) => {
    image.src = src;
    picture.style.setProperty(
      "--sdr-studio-bg",
      `url("${String(src).replace(/"/g, "%22")}")`
    );
  };
  setPicture(studio.image || "");
  image.onerror = () => {
    setPicture("");
  };
  picture.appendChild(image);
  head.appendChild(picture);
  const info = el("div", "sdr-dp-pfinfo");
  info.appendChild(el("div", "sdr-dp-pfname", studio.name || ""));
  info.appendChild(
    el(
      "div",
      "sdr-dp-pfmeta",
      t("dp.panel.newStatFav", {
        n: group.items.length,
        date: group.newest || "—",
      })
    )
  );
  head.appendChild(info);
  const back = el("button", "sdr-dp-extbtn", I.back) as HTMLButtonElement;
  back.type = "button";
  back.title = t("dp.panel.backToStudios");
  back.setAttribute("aria-label", back.title);
  back.addEventListener("click", () => pageActions().switchView("studios"));
  head.appendChild(back);
  content.appendChild(head);

  const actions = el("div", "sdr-dp-pfactions");
  if (studio.localId) {
    const home = el(
      "button",
      "sdr-dp-btn",
      t("dp.panel.studioPage")
    ) as HTMLButtonElement;
    home.type = "button";
    home.addEventListener("click", () => {
      window.location.assign(appUrl(`/studios/${studio.localId}`));
    });
    actions.appendChild(home);
  }
  const onBox = el(
    "a",
    "sdr-dp-btn",
    `${brandName(endpoint)}${I.ext}`
  ) as HTMLAnchorElement;
  onBox.href = `${boxWebBase(endpoint)}/studios/${studio.stashId}`;
  onBox.target = "_blank";
  onBox.rel = "noopener noreferrer";
  actions.appendChild(onBox);
  content.appendChild(actions);

  renderFilterScenes(content, group.items, "studioFilter");
}

/** The paginated scene list both filter views end with. */
function renderFilterScenes(
  content: HTMLElement,
  items: SceneItemLike[],
  view: string
): void {
  // The unread border still applies here: reading scenes from the follow view's
  // "Details" must mark them read.
  const all = sortItems(
    filterItems(items, state.search),
    state.sort || "date-desc"
  );
  const perPage = toNum(dpPrefs().perPage, 24);
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const start = (state.page - 1) * perPage;
  content.appendChild(
    sceneGrid(all.slice(start, start + perPage) as never, { unread: true })
  );
  if (all.length && totalPages > 1) {
    const pager = pagerBar(
      view,
      all.length,
      totalPages,
      perPage,
      {},
      pagerContext()
    );
    if (pager) content.appendChild(pager);
  }
  layoutCardGrid();
}
