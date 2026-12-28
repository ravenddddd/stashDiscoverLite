/**
 * The scene dialog's lifecycle, moved out of `main.ts`.
 *
 * Opening a scene: build the slide list, mount the frame, fetch the catalog
 * detail and the r18 shots, and keep pagination working across the cards that
 * launched it. The dialog deliberately leaves browser history alone; closing it
 * changes state only, so no duplicate entries pile up behind the back button.
 *
 * The only things this module cannot own are the three actions the dialog's
 * footer performs — they touch the tab and the decision store, and are handed in
 * by `installDialogController`.
 */
import { refreshBoxScene, catalogScene } from "@/api/catalog";
import { sceneShots, type SceneShots } from "@/api/media";
import { pluginErrorMessage } from "@/api/plugin-op";
import { getStashBoxes } from "@/data/source-rows";
import { sceneImages } from "@/data/catalog-rows";
import { catalogDetailToScene } from "@/data/catalog-scene";
import { dialogState, type DialogItem, type DialogScene } from "./dialog-state";
import { canTurnListPage, turnListPage } from "@/ui/scene-list/pager";
import { dedupeUrls } from "@/lib/format";
import { t } from "@/lib/i18n";
import {
  ensureShotImages,
  localImage,
  prefetchImages,
} from "@/lib/image-cache";
import { imageRef, type ImageRef } from "@/data/image-ref";
import { ensureHostVerdict, hostnameOf } from "@/stores/scraper-network";
import { isVideo } from "./carousel/media";
import { type CarouselNoShots, useCarousel } from "./carousel/state";
import {
  collectNav,
  itemKind,
  nextVisibleEntry,
  type DecisionKind,
  type NavEntry,
} from "./nav";
import {
  closeDialogSearch,
  openDialogSearch,
  requestDialogSearch,
  updateDialogSearchScene,
} from "./search/state";
import { setSceneActionHandlers } from "./actions/row";
import { setDialogDetails } from "./details/state";
import {
  dismissSceneDialog,
  mountSceneDialog,
  presentSceneDialog,
  setSceneDialogHandlers,
  setSceneDialogTitle,
} from "./scene-dialog";
import { lightboxJustClosed } from "@/ui/lightbox/lightbox";

export type { DialogItem, DialogScene } from "./dialog-state";

export interface DialogActions {
  /** The footer's "hide" action; its promise settles with the write. */
  hide(item: DialogItem): Promise<void> | undefined;
  /** The footer's "want" toggle; its promise settles with the write. */
  want(item: DialogItem): Promise<void> | undefined;
  /**
   * The dialog closed. Whatever the reader decided while it was open is
   * applied to the list here, once — a card leaving on every click would make
   * the page behind flash under the dialog.
   */
  closed?(): void;
  toast(text: string, options?: Record<string, unknown>): void;
}

let actions: DialogActions | null = null;

type DialogItemListener = (item: DialogItem | null) => void;
const itemListeners = new Set<DialogItemListener>();

/**
 * Subscribes to the scene the dialog is showing: the opened card, every step
 * to a neighbour, and null when the dialog closes. A surface behind the dialog
 * uses this to follow the current card without reading the dialog's stores.
 */
export function subscribeDialogItem(listener: DialogItemListener): () => void {
  itemListeners.add(listener);
  return () => {
    itemListeners.delete(listener);
  };
}

function announceDialogItem(item: DialogItem | null): void {
  for (const listener of [...itemListeners]) listener(item);
}

let galleryDone = false;
let gallerySeq = 0;
let keep: string[] = [];
let extra: string[] = [];
let nav: { list: NavEntry[]; idx: number } = {
  list: [],
  idx: -1,
};
/** A page turn is in flight: further steps would land on the old page. */
let turning = false;
let dialogSeq = 0;
// The detail read's own generation: bumped by every open, close and refresh,
// so an older answer never paints over a newer one. Kept apart from
// `dialogSeq` because a pending page turn belongs to the dialog session.
let detailSeq = 0;
/**
 * The kind each card had when this dialog first saw it. Reset for a fresh
 * dialog, kept across the scene changes made while it stays open.
 */
let seenKinds: Map<string, DecisionKind> | null = null;
/** Whether this dialog was opened from one of the page's own lists. */
let openedFromPage = false;
const preloaded: Record<string, true> = Object.create(null);

// Back leaves the page now; keep the dialog from outliving the route it was
// opened on. This only listens — it never writes history.
//
// Stash's lightbox closes by stepping back through a history entry of its own;
// that popstate is the lightbox leaving, not the page, so it must not take the
// dialog with it.
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    // The lightbox closes through a history entry of its own; that popstate
    // is the lightbox leaving, not the page.
    if (document.querySelector(".Lightbox") || lightboxJustClosed()) return;
    if (dialogState.item) closeSceneDialog();
  });
}

function currentItem(): DialogItem | null {
  return (dialogState.item as DialogItem | null) ?? null;
}

/** The dialog's current scene and the guard its async work paints behind. */
interface SceneTarget {
  item: DialogItem;
  endpoint: string;
  sceneId: string;
  stillCurrent(): boolean;
}

function sceneTarget(): SceneTarget | null {
  const item = currentItem();
  const endpoint = String(item?.endpoint ?? "");
  const sceneId = item?.scene?.id;
  if (!item || !endpoint || sceneId === undefined || sceneId === null) {
    return null;
  }
  const mySeq = dialogSeq;
  return {
    item,
    endpoint,
    sceneId: String(sceneId),
    stillCurrent: () => mySeq === dialogSeq && dialogState.item === item,
  };
}

/** The decision kind the dialog's scene carries now, or null. */
function currentDecisionKind(): DecisionKind | null {
  const item = currentItem();
  return item ? itemKind(item) : null;
}

/** The nearest visible card in one direction, in the dialog's snapshot. */
function nextVisible(from: number, delta: 1 | -1): NavEntry | null {
  return nextVisibleEntry(from, delta, nav.list);
}

/**
 * Moves the dialog one card; returns true when the move was taken (the key
 * press is then consumed).
 *
 * At the edge of a page the list behind turns it asynchronously; when that
 * page does not exist either, `onExhausted` runs — the caller that has
 * nothing left to show (a decision's "next", say) closes the dialog there.
 */
export function dialogNavStep(
  delta: number,
  onExhausted?: () => void
): boolean {
  if (turning) return true;
  if (!nav.list.length || nav.idx < 0) return false;
  const target = nextVisible(nav.idx, delta < 0 ? -1 : 1);
  if (!target) {
    // The edge of a page: the pager that owns this row turns it and hands
    // back the row the dialog opens.
    const current = nav.list[nav.idx]?.item;
    if (!current) return false;
    const pending = turnListPage(delta < 0 ? -1 : 1, current);
    // The page turn belongs to the dialog that asked for it: the reader may
    // close it or step to another scene while the list is turning.
    const seq = dialogSeq;
    turning = true;
    void pending
      .then((edge) => {
        if (seq !== dialogSeq || !dialogState.item) return;
        const item = edge as DialogItem | null;
        if (item) openSceneDialog(item);
        else onExhausted?.();
      })
      .catch(() => {
        // A failed turn has no edge card to open. The caller's "nothing left"
        // answer still applies: a decision's "next" must not leave the dialog
        // on a scene the reader just hid.
        if (seq === dialogSeq && dialogState.item) onExhausted?.();
      })
      .finally(() => {
        turning = false;
      });
    return true;
  }
  openSceneDialog(target.item);
  return true;
}

export function openSceneDialog(
  item: DialogItem,
  options: { fromPage?: boolean } = {}
): void {
  // A closed dialog is a new session: the kinds recorded for the previous
  // one mean nothing here, and so does the surface that opened it. A step to
  // the next card keeps both.
  if (!dialogState.item) {
    seenKinds = null;
    openedFromPage = options.fromPage === true;
  }
  dialogSeq += 1;
  const read = ++detailSeq;
  dialogState.item = item;
  dialogState.detail = null;
  if (!seenKinds) seenKinds = new Map();
  nav = collectNav(item, seenKinds);

  // The covers ride on the item on some surfaces (the Discover lists) and on
  // the scene alone on others (a catalog row, which the entity lists carry);
  // both are the same list, so either answers the opening slide. An item that
  // carries an empty list still gets the scene's covers.
  const covers = item.images?.length ? item.images : (item.scene.images ?? []);
  const list = covers
    .map((image) => image?.url)
    .filter((url): url is string => typeof url === "string" && !!url);
  galleryDone = false;
  // The gallery generation is its own counter, not the dialog's number: a
  // refresh bumps it too, and reusing `seq` let a refresh's generation equal
  // the next open's, so an old shots answer could pass the guard.
  gallerySeq += 1;
  extra = [];

  // The cover uses the cached file when the last sync downloaded one, and the
  // source URL otherwise; the sync prefetch fills the rest in the background.
  const initial = list[0] ?? "";
  useCarousel.getState().reset(initial ? [initial] : []);
  // The backend records "none" (queried, empty) and "nosource" (nothing it
  // can query) on the row. Either is a known "no screenshots", so the badge
  // is part of the first frame; otherwise the store call decides.
  const cachedShots = item.shotsStatus ?? "";
  useCarousel
    .getState()
    .setShots(
      cachedShots === "none" || cachedShots === "nosource" ? "none" : "unknown"
    );
  keep = list.slice();

  // The studio card's logo downloads in the background like the covers; the
  // card shows the source URL until the local file lands.
  const studio = (
    item.scene as {
      studio?: { id?: string; image?: string | null };
    }
  ).studio;
  prefetchImages([
    imageRef("studio", item.endpoint, studio?.id, studio?.image),
  ]);

  // The body renders these stores directly; seed them before the frame opens
  // so the first paint already has the right scene.
  setDialogDetails(item, item.scene);
  openDialogSearch(item, item.scene);

  // At the edge of a page the arrows stay live when the list behind the
  // dialog has a neighbouring page to turn to.
  const canTurn = (delta: 1 | -1): boolean => canTurnListPage(delta, item);

  mountSceneDialog();
  presentSceneDialog({
    title: (item.scene.title || item.scene.code) ?? "",
    // "More cards this way" counts only the ones the list still shows: a
    // card decided while the dialog was open is out of the view, and the
    // arrows must not promise it.
    canPrev: nextVisible(nav.idx, -1) !== null || canTurn(-1),
    canNext: nextVisible(nav.idx, 1) !== null || canTurn(1),
  });
  announceDialogItem(item);

  const sceneId = item.scene.id;
  const endpoint = String(item.endpoint ?? "");
  const loadDetail =
    sceneId === undefined || sceneId === null || !endpoint
      ? Promise.resolve(null)
      : catalogScene(endpoint, String(sceneId));

  loadDetail
    .then((row) => {
      // A late detail from the previous scene — or from before a refresh —
      // must not paint over what is on screen now.
      if (read !== detailSeq) return;
      // The link groups draw the site icons; queue them with the covers so
      // the next open of this scene is local. The detail row is the only
      // read that carries them (the list projection leaves the URLs out).
      if (row) {
        prefetchImages(
          (row.urls ?? []).map((entry) =>
            imageRef("icon", row.endpoint, row.id, entry.icon)
          )
        );
      }
      const detail = row
        ? {
            scene: catalogDetailToScene(row),
            images: sceneImages(row).map((image) => ({
              url: image.url,
              type: "image",
            })),
          }
        : { scene: item.scene, images: item.images ?? [] };
      dialogState.detail = detail;
      const scene = detail.scene as DialogScene;
      setDialogDetails(dialogState.item, scene);
      setSceneDialogTitle(String(scene.title || scene.code || ""));
      updateDialogSearchScene(scene);
      probeGallery(item);
    })
    .catch((error: unknown) => {
      if (read !== detailSeq) return;
      console.warn(
        "[SDL] catalog scene read failed:",
        (error as Error | null)?.message ?? error
      );
      // A failed read must not leave the dialog without a gallery.
      probeGallery(item);
    });
}

export function closeSceneDialog(): void {
  // Invalidate reads and page turns that named this dialog: a closing reader
  // must not see it reopen when a pending turn lands, and a late shot answer
  // must not paint a closed gallery or toast over the next page.
  dialogSeq += 1;
  gallerySeq += 1;
  detailSeq += 1;
  closeDialogSearch();
  dismissSceneDialog();
  dialogState.item = null;
  dialogState.detail = null;
  nav = { list: [], idx: -1 };
  seenKinds = null;
  openedFromPage = false;
  announceDialogItem(null);
  actions?.closed?.();
}

/** Which surface behind the dialog owns the decision's repaint. */
export function dialogDecisionSurface(): "page" | "tab" {
  return openedFromPage ? "page" : "tab";
}

/** The dialog generation: a close, a fresh open or a step moves it. */
export function dialogSequence(): number {
  return dialogSeq;
}

function recomputeImages(): void {
  if (!dialogState.item) return;
  const merged = dedupeUrls(keep.concat(extra));
  if (!merged.length) return;
  if (merged.join("|") === useCarousel.getState().images.join("|")) return;
  useCarousel.getState().setImages(merged);
  preloadImages(merged);
}

/** Preloads each slide's actual source: the cached file or the URL. */
function preloadImages(urls: readonly string[]): void {
  for (const url of urls) {
    // The preview trailer is a video slide, not an image to preload.
    if (!url || isVideo(url)) continue;
    const src = localImage(url) || url;
    if (!src || preloaded[src]) continue;
    preloaded[src] = true;
    const image = new Image();
    image.src = src;
  }
}

/**
 * The browser-side pass an `auto` route asks for: use the host's stored
 * verdict, check it once when it is unknown, and put the list in the shot
 * pool only when this browser cannot reach it.
 *
 * The URLs stay in the slide list either way; `localImage` picks the cached
 * file up once the download lands.
 */
/** One danger toast for a failed screenshot fetch, the trailer's twin. */
function toastShotsFailed(reason?: string): void {
  const text = reason
    ? `${t("sdl.dialog.carousel.shotsFailed")}: ${reason}`
    : t("sdl.dialog.carousel.shotsFailed");
  actions?.toast(text, { variant: "danger" });
}

async function probeShots(
  endpoint: string,
  sceneId: string,
  route: string | undefined,
  urls: readonly string[]
): Promise<void> {
  if (route !== "auto") return;
  const first = urls.find((url) => /^https?:\/\//i.test(url));
  if (!first) return;
  const host = hostnameOf(first);
  if (!host) return;
  if (await ensureHostVerdict(host, first)) return;
  await ensureShotImages({ endpoint, sceneId, urls });
}

/**
 * Screenshot URLs come from the backend: it maps the scene's r18.dev link to
 * its JSON endpoint, fetches it on the Stash host and caches the result on the
 * scene row. Nothing is derived from the code or enumerated here; covers are
 * already in `keep` and are served from the local image cache.
 */
/**
 * The backend's reason code as the store's data; the carousel words it at
 * render, so a locale change re-translates the tip.
 */
function noShotsOf(result: SceneShots): CarouselNoShots | null {
  const reason = result.reason;
  if (reason !== "empty" && reason !== "nosource" && reason !== "withheld") {
    return null;
  }
  return { reason, rule: result.rule ?? "" };
}

/**
 * Applies one shots answer: the trailer slide, the album and the corner.
 * The caller has already checked its generation; this repaints the album.
 */
function settleAlbum(
  item: DialogItem,
  sceneId: string,
  shots: SceneShots | null | undefined
): void {
  if (shots?.status) item.shotsStatus = shots.status;
  const urls = shots?.urls ?? [];
  const trailer = shots?.trailer_local || shots?.trailer || "";
  if (trailer) {
    // The trailer is a slide between the cover and the shots; its file is
    // fetched only when the reader presses play.
    useCarousel.getState().setTrailer({
      external: String(shots?.trailer ?? ""),
      local: String(shots?.trailer_local ?? ""),
      endpoint: String(item.endpoint ?? ""),
      sceneId,
    });
  }
  extra = dedupeUrls((trailer ? [trailer] : []).concat(urls));
  if (shots?.status === "off") useCarousel.getState().setTrailer(null);
  const reason = shots && !urls.length ? noShotsOf(shots) : null;
  useCarousel
    .getState()
    .setShots(
      shots?.status === "off" ? "off" : urls.length ? "found" : "none",
      shots?.status === "off" ? null : reason
    );
  recomputeImages();
}

function probeGallery(item: DialogItem): void {
  if (galleryDone) return;
  galleryDone = true;
  const mySeq = gallerySeq;

  const flush = () => {
    if (mySeq !== gallerySeq) return;
    recomputeImages();
  };

  const sceneId = item.scene.id;
  if (sceneId === undefined || sceneId === null || !item.endpoint) {
    // Nothing to ask: stop the fetching label and settle on "no shots".
    useCarousel.getState().setShots("none");
    flush();
    return;
  }

  sceneShots(String(item.endpoint), String(sceneId))
    .then(async (result) => {
      if (mySeq !== gallerySeq) return;
      if (result?.status === "error") {
        toastShotsFailed(result.error);
      }
      await probeShots(
        String(item.endpoint),
        String(sceneId),
        result?.route,
        result?.urls ?? []
      );
      if (mySeq !== gallerySeq) return;
      settleAlbum(item, String(sceneId), result);
    })
    .catch((error: unknown) => {
      if (mySeq !== gallerySeq) return;
      console.warn(
        "[SDL] shot fetch failed:",
        (error as Error | null)?.message ?? error
      );
      toastShotsFailed(pluginErrorMessage(error));
      // A failed probe is not a reason to keep the fetching label up.
      useCarousel.getState().setShots("none");
      flush();
    });
}

/**
 * Re-reads one scene from its box, writes it back to the catalog and repaints
 * the dialog. The header, detail and search panel all read the same stores the
 * first open uses, so this is the open path without the frame work.
 */
async function refreshCurrentScene(): Promise<void> {
  // A scene with no source or scene id has no box to ask; the button stays
  // harmless rather than explaining a corner case.
  const target = sceneTarget();
  if (!target) return;
  const { item, endpoint, sceneId, stillCurrent } = target;
  // This answer supersedes the detail read the open path started, and a
  // newer refresh supersedes this one.
  const read = ++detailSeq;
  const stale = (): boolean => read !== detailSeq || !stillCurrent();

  try {
    const boxes = await getStashBoxes();
    if (stale()) return;
    const box = boxes.find(
      (entry) => String(entry.endpoint).toLowerCase() === endpoint.toLowerCase()
    );
    if (!box) throw new Error("source is not configured");

    const card = await refreshBoxScene({
      endpoint: box.endpoint,
      sceneId: String(sceneId),
    });
    if (stale()) return;
    if (!card) throw new Error("scene not found on the source");

    const row = await catalogScene(box.endpoint, String(sceneId));
    if (stale()) return;
    if (!row) throw new Error("catalog row is missing");

    const images: Array<ImageRef | null> = [];
    // The displayed images, so an owned row's library screenshot stands in
    // for the source cover instead of both being fetched.
    for (const image of sceneImages(row)) {
      images.push(imageRef("image", row.endpoint, row.id, image.url));
    }
    for (const entry of row.performers ?? []) {
      images.push(imageRef("performer", row.endpoint, entry.id, entry.image));
    }
    for (const entry of row.urls ?? []) {
      images.push(imageRef("icon", row.endpoint, row.id, entry.icon));
    }
    images.push(
      imageRef("studio", row.endpoint, row.studio?.id, row.studio?.image)
    );
    const covers = sceneImages(row)
      .map((image) => image.url)
      .filter((url) => !!url);
    // The conversion seeds the local-image map; prefetching after it keeps
    // files that are already on disk out of the queue.
    const updated = catalogDetailToScene(row) as unknown as DialogScene;
    prefetchImages(images);
    dialogState.detail = {
      scene: updated,
      images: covers.map((url) => ({ url, type: "image" })),
    };
    if (dialogState.item) {
      (dialogState.item as DialogItem).scene = updated;
      // The carousel is built from the item's covers plus the shot slides;
      // a refresh has to replace the covers, or it keeps serving the ones it
      // opened with.
      (dialogState.item as DialogItem).images = covers.map((url) => ({ url }));
      keep = covers.slice();
    }
    setDialogDetails(dialogState.item, updated);
    setSceneDialogTitle(String(updated.title || updated.code || ""));
    updateDialogSearchScene(updated);

    // The cached shot verdict may predate the scene's current links; a refresh
    // is the user asking to check again, so bypass the TTL.
    const shotSeq = ++gallerySeq;
    try {
      const shots = await sceneShots(box.endpoint, String(sceneId), true);
      if (shotSeq !== gallerySeq || stale()) return;
      await probeShots(
        box.endpoint,
        String(sceneId),
        shots?.route,
        shots?.urls ?? []
      );
      if (shotSeq !== gallerySeq || stale()) return;
      settleAlbum(item, String(sceneId), shots);
    } catch (error) {
      console.warn(
        "[SDL] refresh shots failed:",
        (error as Error | null)?.message ?? error
      );
      if (!stale()) toastShotsFailed(pluginErrorMessage(error));
    }
    if (!stale()) actions?.toast(t("sdl.dialog.action.refreshed"));
  } catch (error) {
    if (stale()) return;
    actions?.toast(
      t("sdl.general.failed", {
        subject: t("sdl.dialog.action.refresh"),
        message: pluginErrorMessage(error),
      }),
      { variant: "danger" }
    );
  }
}

/**
 * Re-fetches the album, bypassing the shots TTL: the no-shots badge's click,
 * or the manual scrape's specified link. The scene itself is not re-read; a
 * found gallery replaces the empty slide list, and a still-empty one keeps
 * its reason.
 */
async function fetchShotsFrom(link?: string): Promise<void> {
  const target = sceneTarget();
  if (!target) return;
  // The reader is asking now: the open-time probe must not start later or
  // repaint a cached verdict under this request.
  galleryDone = true;
  const shotSeq = ++gallerySeq;
  const keep = useCarousel.getState().noShots;
  // The corner shows its fetching label while the request runs.
  useCarousel.getState().setShots("unknown");
  try {
    const shots = await sceneShots(target.endpoint, target.sceneId, true, link);
    if (shotSeq !== gallerySeq || !target.stillCurrent()) return;
    await probeShots(
      target.endpoint,
      target.sceneId,
      shots?.route,
      shots?.urls ?? []
    );
    if (shotSeq !== gallerySeq || !target.stillCurrent()) return;
    settleAlbum(target.item, target.sceneId, shots);
  } catch (error) {
    if (shotSeq !== gallerySeq || !target.stillCurrent()) return;
    console.warn(
      "[SDL] refetch shots failed:",
      (error as Error | null)?.message ?? error
    );
    toastShotsFailed(pluginErrorMessage(error));
    // The failure is not a new verdict: put the corner back as it was.
    useCarousel.getState().setShots("none", keep);
  }
}

async function refetchShots(): Promise<void> {
  return fetchShotsFrom();
}

async function scrapeShots(link: string): Promise<void> {
  return fetchShotsFrom(link);
}

/**
 * Registers the callbacks the dialog, its action row and its search panel need.
 * Called once at startup by `init.ts`.
 */
export function installDialogController(next: DialogActions): void {
  actions = next;

  setSceneDialogHandlers({
    onClose: closeSceneDialog,
    onPrev: () => dialogNavStep(-1),
    onNext: () => dialogNavStep(1),
  });

  setSceneActionHandlers({
    search: () => requestDialogSearch(),
    hide: () => {
      const item = currentItem();
      return item ? actions?.hide(item) : undefined;
    },
    want: () => {
      const item = currentItem();
      return item ? actions?.want(item) : undefined;
    },
    wanted: () => currentDecisionKind() === "wanted",
    hidden: () => currentDecisionKind() === "hidden",
    refresh: refreshCurrentScene,
    refetchShots,
    scrapeShots,
  });
}
