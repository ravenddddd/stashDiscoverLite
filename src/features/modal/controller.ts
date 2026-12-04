/**
 * The scene modal's lifecycle, moved out of `main.ts`.
 *
 * Opening a scene: build the slide list, mount the frame, fetch the catalog
 * detail and the r18 shots, and keep pagination working across the cards that
 * launched it. The modal deliberately leaves browser history alone; closing it
 * changes state only, so no duplicate entries pile up behind the back button.
 *
 * The only things this module cannot own are the three actions the modal's
 * footer performs — they touch the tab and the ignore store, and are handed in
 * by `installModalController`.
 */
import { refreshBoxScene, catalogScene, sceneShots } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { getStashBoxes } from "@/data/source-rows";
import { catalogDetailToScene } from "@/data/catalog-scene";
import { modalState } from "./modal-state";
import { cardItemOf } from "@/lib/card-items";
import { dedupeUrls } from "@/lib/format";
import { t } from "@/lib/i18n";
import {
  ensureShotImages,
  localImage,
  prefetchImages,
} from "@/lib/image-cache";
import { ensureHostVerdict, hostnameOf } from "@/lib/scraper-network";
import { useCarousel } from "./carousel-state";
import { localDateStr } from "@/lib/dates";
import {
  openModalSearch,
  requestModalSearch,
  updateModalSearchScene,
} from "./search-state";
import { kindOf } from "@/stores/decisions";
import { setSceneActionHandlers } from "./ui/actions";
import { setModalDetails } from "./ui/details";
import {
  closeSceneModal,
  mountSceneModal,
  openSceneModal,
  setSceneModalHandlers,
  setSceneModalTitle,
} from "./ui/scene-modal";
import { setSearchPanelHandlers } from "./ui/search-panel";
import { lightboxJustClosed } from "@/ui/lightbox";

export interface ModalScene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  [key: string]: unknown;
}

export interface ModalItem {
  endpoint?: string | null;
  scene: ModalScene;
  images?: Array<{ url?: string | null } | null> | null;
  /** The box record, needed for the performer profile lookup. */
  box?: unknown;
  /** The last `shots.fetch` verdict, carried on the catalog item. */
  shotsStatus?: string;
  [key: string]: unknown;
}

export interface ModalActions {
  /** The footer's "ignore" action. */
  ignore(item: ModalItem): void;
  /** The footer's "want" toggle. */
  want(item: ModalItem): void;
  /**
   * The dialog closed. Whatever the reader decided while it was open is
   * applied to the list here, once — a card leaving on every click would make
   * the page behind flash under the dialog.
   */
  closed?(): void;
  /**
   * Turn the list behind the dialog by one page and hand back the card to
   * open — the first on the next page, the last on the previous one. Null
   * when there is no such page. Which list answers is the pager registry's
   * question (`ui/list-pager`), not the dialog's.
   */
  turnPage?(delta: 1 | -1, anchor: Element | null): Promise<Element | null>;
  /**
   * Whether that page exists, synchronously — the dialog's arrow stays
   * enabled at the edge of a page instead of going dead.
   */
  canTurn?(delta: 1 | -1, anchor: Element | null): boolean;
  toast(text: string, options?: Record<string, unknown>): void;
}

interface NavEntry {
  item: ModalItem;
  el: Element;
  /**
   * The decision kind this card had the first time the dialog saw it.
   *
   * The dialog's snapshot is taken at open, and a decision made while it is
   * open only removes the card from the grid when the dialog closes — so
   * stepping has to know which cards the list behind no longer shows. A card
   * whose kind differs from the one recorded here was decided during this
   * dialog, and every decision takes the scene out of the view it was opened
   * under (normal hides both kinds; the wanted and ignored views hide
   * everything else). A second press that lands back on the recorded kind —
   * clearing it in the normal view, say — is visible again.
   */
  kind: "wanted" | "ignored" | null;
}

let actions: ModalActions | null = null;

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
let modalSeq = 0;
/**
 * The kind each card had when this dialog first saw it. Reset for a fresh
 * dialog, kept across the scene changes made while it stays open.
 */
let seenKinds: Map<string, "wanted" | "ignored" | null> | null = null;
const preloaded: Record<string, true> = Object.create(null);

// Back leaves the page now; keep the modal from outliving the route it was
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
    if (modalState.modal) closeModal();
  });
}

function currentItem(): ModalItem | null {
  return (modalState.modal as ModalItem | null) ?? null;
}

/** The decision kind the modal's scene carries now, or null. */
function currentDecisionKind(): "wanted" | "ignored" | null {
  const item = currentItem();
  if (!item) return null;
  const box = item.box as { endpoint?: unknown } | undefined;
  const endpoint = String(item.endpoint ?? box?.endpoint ?? "");
  const id = String(item.scene?.id ?? "");
  if (!endpoint || !id) return null;
  return kindOf(endpoint, id);
}

function itemOf(node: Element): ModalItem | null {
  const item = cardItemOf(node) as ModalItem | null;
  return item?.scene ? item : null;
}

/** `<endpoint>:<scene id>` for an item, empty when it names no scene. */
function itemKey(item: ModalItem): string {
  const box = item.box as { endpoint?: unknown } | undefined;
  const endpoint = String(item.endpoint ?? box?.endpoint ?? "").toLowerCase();
  const id = String(item.scene?.id ?? "").toLowerCase();
  return endpoint && id ? `${endpoint}:${id}` : "";
}

/** The decision kind an item carries now. */
function itemKind(item: ModalItem): "wanted" | "ignored" | null {
  const box = item.box as { endpoint?: unknown } | undefined;
  const endpoint = String(item.endpoint ?? box?.endpoint ?? "");
  const id = String(item.scene?.id ?? "");
  if (!endpoint || !id) return null;
  return kindOf(endpoint, id);
}

/**
 * The nearest card in one direction whose decision kind still matches the
 * one recorded when the dialog saw it — i.e. one the list still shows.
 *
 * Exported for the test: the rule is the fix for a decided scene being
 * stepped back into, and it is easy to state without the dialog's machinery.
 */
export function nextVisibleEntry(
  from: number,
  delta: 1 | -1,
  list: readonly NavEntry[] = nav.list,
  kindNow: (item: ModalItem) => "wanted" | "ignored" | null = itemKind
): NavEntry | null {
  for (let i = from + delta; i >= 0 && i < list.length; i += delta) {
    const entry = list[i];
    if (entry && kindNow(entry.item) === entry.kind) return entry;
  }
  return null;
}

/** The nearest visible card in one direction, skipping decided ones. */
function nextVisible(from: number, delta: 1 | -1): NavEntry | null {
  return nextVisibleEntry(from, delta);
}

/**
 * The pages the modal can step through are the sibling cards in the same
 * container. Cards and table rows both register their item (`lib/card-items`),
 * so the performer tab, studio tab, discover page and performer modal all work
 * without knowing about this.
 */
function collectNav(anchor: Element | null): void {
  nav = { list: [], idx: -1 };
  if (!anchor?.closest) return;
  // The overview draws its rows as a slick carousel; the other lists are the
  // shared grid. Both hold sibling cards the dialog can step through.
  const host =
    anchor.closest(".sdl-card-grid") ??
    anchor.closest(".sdl-dp-carousel") ??
    anchor.closest("tbody");
  if (!host) return;

  // Slick clones the edge slides for its loop; a clone carries no card item
  // (the property lives on the DOM node, not the copy). A click there maps
  // back to the slide it cloned, so the dialog still knows where it opened.
  let anchorNode: Element = anchor;
  const cloned = anchor.closest(".slick-cloned");
  if (cloned) {
    const index = cloned.getAttribute("data-index");
    const original =
      index === null
        ? null
        : host.querySelector(
            `.slick-slide[data-index="${index}"]:not(.slick-cloned)`
          );
    const card = original?.querySelector(".sdl-scene-card") ?? null;
    if (card) anchorNode = card;
  }

  const nodes = host.querySelectorAll(".sdl-scene-card, tr");
  const list: NavEntry[] = [];
  if (!seenKinds) seenKinds = new Map();
  const seen = seenKinds;
  let idx = -1;
  for (const node of nodes) {
    // Slick's clones are copies of the edge slides: they carry no item (the
    // registry is keyed by the original element), and must not be counted.
    if (node.closest(".slick-cloned")) continue;
    const item = itemOf(node);
    if (!item) continue;
    const key = itemKey(item);
    // First sighting wins: a later collection happens after decisions have
    // been written, and would otherwise bless the new kind as the baseline.
    if (key && !seen.has(key)) seen.set(key, itemKind(item));
    if (node === anchorNode || node.contains(anchorNode)) idx = list.length;
    list.push({
      item,
      el: node,
      kind: key ? (seen.get(key) ?? null) : itemKind(item),
    });
  }
  nav = { list, idx };
}

/**
 * Moves the dialog one card; returns true when the move was taken (the key
 * press is then consumed).
 *
 * At the edge of a page the list behind turns it asynchronously; when that
 * page does not exist either, `onExhausted` runs — the caller that has
 * nothing left to show (a decision's "next", say) closes the dialog there.
 */
export function modalNavStep(delta: number, onExhausted?: () => void): boolean {
  if (turning) return true;
  if (!nav.list.length || nav.idx < 0) return false;
  const target = nextVisible(nav.idx, delta < 0 ? -1 : 1);
  if (!target) {
    // The edge of a page: whichever list registered the card's grid turns it
    // and hands back the card the dialog opens.
    const anchor = nav.list[nav.idx]?.el ?? null;
    const pending = actions?.turnPage
      ? actions.turnPage(delta < 0 ? -1 : 1, anchor)
      : null;
    if (!pending) return false;
    // The page turn belongs to the dialog that asked for it: the reader may
    // close it or step to another scene while the list is turning.
    const seq = modalSeq;
    turning = true;
    void pending
      .then((edge) => {
        if (seq !== modalSeq || !modalState.modal) return;
        const item = edge ? itemOf(edge) : null;
        if (item) openModal(item, edge);
        else onExhausted?.();
      })
      .catch(() => {
        // A failed turn has no edge card to open. The caller's "nothing left"
        // answer still applies: a decision's "next" must not leave the dialog
        // on a scene the reader just hid.
        if (seq === modalSeq && modalState.modal) onExhausted?.();
      })
      .finally(() => {
        turning = false;
      });
    return true;
  }
  openModal(target.item, target.el);
  return true;
}

export function openModal(
  item: ModalItem,
  anchor: Element | null = null
): void {
  // A closed dialog is a new session: the kinds recorded for the previous
  // one mean nothing here. Changes made while a dialog stays open keep them.
  if (!modalState.modal) seenKinds = null;
  const seq = ++modalSeq;
  modalState.modal = item;
  modalState.modalDetail = null;
  collectNav(anchor);

  const list = (item.images ?? [])
    .map((image) => image?.url)
    .filter((url): url is string => typeof url === "string" && !!url);
  galleryDone = false;
  // The gallery generation is its own counter, not the modal's number: a
  // refresh bumps it too, and reusing `seq` let a refresh's generation equal
  // the next open's, so an old shots answer could pass the guard.
  gallerySeq += 1;
  keep = [];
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
  const studio = (item.scene as { studio?: { image?: string | null } }).studio;
  if (studio?.image) prefetchImages([studio.image]);

  // The body renders these stores directly; seed them before the frame opens
  // so the first paint already has the right scene.
  setModalDetails(item, item.scene);
  openModalSearch(item, item.scene);

  // At the edge of a page the arrows stay live when the list behind the
  // dialog has a neighbouring page to turn to.
  const anchorEl = nav.idx >= 0 ? (nav.list[nav.idx]?.el ?? null) : null;
  const canTurn = (delta: 1 | -1): boolean =>
    actions?.canTurn?.(delta, anchorEl) === true;

  mountSceneModal();
  openSceneModal({
    index: nav.idx,
    count: nav.list.length,
    title: (item.scene.title || item.scene.code) ?? "",
    // The dialog's header marks a scene that is not out yet, the same word
    // its card wears.
    upcoming:
      !!item.scene.release_date &&
      item.scene.release_date > localDateStr(new Date()),
    // "More cards this way" counts only the ones the list still shows: a
    // card decided while the dialog was open is out of the view, and the
    // arrows must not promise it.
    canPrev: nextVisible(nav.idx, -1) !== null || canTurn(-1),
    canNext: nextVisible(nav.idx, 1) !== null || canTurn(1),
  });

  const sceneId = item.scene.id;
  const endpoint = String(item.endpoint ?? "");
  const loadDetail =
    sceneId === undefined || sceneId === null || !endpoint
      ? Promise.resolve(null)
      : catalogScene(endpoint, String(sceneId));

  loadDetail
    .then((row) => {
      // A late detail from the previous scene must not paint the new one.
      if (seq !== modalSeq) return;
      // The link groups draw the site icons; queue them with the covers so
      // the next open of this scene is local. The detail row is the only
      // read that carries them (the list projection leaves the URLs out).
      if (row) prefetchImages((row.urls ?? []).map((url) => url.icon));
      const detail = row
        ? {
            scene: catalogDetailToScene(row),
            images: (row.images ?? []).map((url) => ({
              url,
              type: "image",
            })),
          }
        : { scene: item.scene, images: item.images ?? [] };
      modalState.modalDetail = detail;
      const scene = detail.scene as ModalScene;
      setModalDetails(modalState.modal, scene);
      setSceneModalTitle(String(scene.title || scene.code || ""));
      updateModalSearchScene(scene);
      probeGallery(item);
    })
    .catch((error: unknown) => {
      if (seq !== modalSeq) return;
      console.warn(
        "[SDL] catalog scene read failed:",
        (error as Error | null)?.message ?? error
      );
      // A failed read must not leave the modal without a gallery.
      probeGallery(item);
    });
}

export function closeModal(): void {
  // Invalidate reads and page turns that named this dialog: a closing reader
  // must not see it reopen when a pending turn lands, and a late shot answer
  // must not paint a closed gallery or toast over the next page.
  modalSeq += 1;
  gallerySeq += 1;
  closeSceneModal();
  modalState.modal = null;
  modalState.modalDetail = null;
  nav = { list: [], idx: -1 };
  seenKinds = null;
  actions?.closed?.();
}

function recomputeImages(): void {
  if (!modalState.modal) return;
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
    if (!url || /\.mp4($|\?)/i.test(url)) continue;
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
    ? `${t("carousel.shotsFailed")}: ${reason}`
    : t("carousel.shotsFailed");
  actions?.toast(text, { variant: "danger" });
}

async function probeShots(
  route: string | undefined,
  urls: readonly string[]
): Promise<void> {
  if (route !== "auto") return;
  const first = urls.find((url) => /^https?:\/\//i.test(url));
  if (!first) return;
  const host = hostnameOf(first);
  if (!host) return;
  if (await ensureHostVerdict(host, first)) return;
  await ensureShotImages(urls);
}

/**
 * Screenshot URLs come from the backend: it maps the scene's r18.dev link to
 * its JSON endpoint, fetches it on the Stash host and caches the result on the
 * scene row. Nothing is derived from the code or enumerated here; covers are
 * already in `keep` and are served from the local image cache.
 */
function probeGallery(item: ModalItem): void {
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
      // Remember the verdict on the item: the next open of the same scene
      // starts with the right badge instead of waiting again.
      if (result?.status) item.shotsStatus = result.status;
      if (result?.status === "error") {
        toastShotsFailed(result.error);
      }
      if (result?.status === "off") {
        // The master switch: no slides, no trailer, no badge.
        useCarousel.getState().setShots("off");
        flush();
        return;
      }
      const urls = result?.urls ?? [];
      await probeShots(result?.route, urls);
      if (mySeq !== gallerySeq) return;
      const trailer = result?.trailer_local || result?.trailer || "";
      if (trailer) {
        // The trailer is a slide between the cover and the shots; its file is
        // fetched only when the reader presses play.
        useCarousel.getState().setTrailer({
          external: String(result?.trailer ?? ""),
          local: String(result?.trailer_local ?? ""),
          endpoint: String(item.endpoint ?? ""),
          sceneId: String(sceneId),
        });
      }
      const slides = (trailer ? [trailer] : []).concat(urls);
      if (slides.length) {
        extra = dedupeUrls(extra.concat(slides));
        useCarousel.getState().setShots("found");
      } else {
        // "none", "nosource", or a failed/missing answer: no gallery. Settle
        // the corner instead of leaving the fetching label up forever.
        useCarousel.getState().setShots("none");
      }
      flush();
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
 * the modal. The header, detail and search panel all read the same stores the
 * first open uses, so this is the open path without the frame work.
 */
async function refreshCurrentScene(): Promise<void> {
  const item = currentItem();
  const endpoint = String(item?.endpoint ?? "");
  const sceneId = item?.scene?.id;
  if (!item || !endpoint || sceneId === undefined || sceneId === null) {
    actions?.toast(t("modal.refresh.unavailable"), { variant: "warning" });
    return;
  }
  // The refresh is several round trips. If the reader steps to another scene
  // (or closes the dialog) while it runs, the answer describes a scene that is
  // no longer on screen and must not paint it.
  const mySeq = modalSeq;
  const stillCurrent = (): boolean =>
    mySeq === modalSeq && modalState.modal === item;

  try {
    const boxes = await getStashBoxes();
    if (!stillCurrent()) return;
    const box = boxes.find(
      (entry) => String(entry.endpoint).toLowerCase() === endpoint.toLowerCase()
    );
    if (!box) throw new Error("source is not configured");

    const card = await refreshBoxScene({
      endpoint: box.endpoint,
      sceneId: String(sceneId),
    });
    if (!stillCurrent()) return;
    if (!card) throw new Error("scene not found on the source");

    const row = await catalogScene(box.endpoint, String(sceneId));
    if (!stillCurrent()) return;
    if (!row) throw new Error("catalog row is missing");

    const imageUrls: string[] = [];
    for (const url of row.images ?? []) {
      if (url) imageUrls.push(url);
    }
    for (const entry of row.performers ?? []) {
      if (entry.image) imageUrls.push(entry.image);
    }
    for (const entry of row.urls ?? []) {
      if (entry.icon) imageUrls.push(entry.icon);
    }
    if (row.studio?.image) imageUrls.push(row.studio.image);
    const covers = (row.images ?? []).filter(
      (url): url is string => typeof url === "string" && !!url
    );
    // The conversion seeds the local-image map; prefetching after it keeps
    // files that are already on disk out of the queue.
    const updated = catalogDetailToScene(row) as unknown as ModalScene;
    prefetchImages(imageUrls);
    modalState.modalDetail = {
      scene: updated,
      images: covers.map((url) => ({ url, type: "image" })),
    };
    if (modalState.modal) {
      (modalState.modal as ModalItem).scene = updated;
      // The carousel is built from the item's covers plus the shot slides;
      // a refresh has to replace the covers, or it keeps serving the ones it
      // opened with.
      (modalState.modal as ModalItem).images = covers.map((url) => ({ url }));
      keep = covers.slice();
    }
    setModalDetails(modalState.modal, updated);
    setSceneModalTitle(String(updated.title || updated.code || ""));
    updateModalSearchScene(updated);

    // The cached shot verdict may predate the scene's current links; a refresh
    // is the user asking to check again, so bypass the TTL.
    const shotSeq = ++gallerySeq;
    try {
      const shots = await sceneShots(box.endpoint, String(sceneId), true);
      const urls = shots?.urls ?? [];
      await probeShots(shots?.route, urls);
      if (shotSeq === gallerySeq && stillCurrent()) {
        if (shots?.status) item.shotsStatus = shots.status;
        const trailer = shots?.trailer_local || shots?.trailer || "";
        if (trailer) {
          useCarousel.getState().setTrailer({
            external: String(shots?.trailer ?? ""),
            local: String(shots?.trailer_local ?? ""),
            endpoint: String(item.endpoint ?? ""),
            sceneId: String(sceneId),
          });
        }
        extra = dedupeUrls((trailer ? [trailer] : []).concat(urls));
        if (shots?.status === "off") {
          useCarousel.getState().setTrailer(null);
        }
        useCarousel
          .getState()
          .setShots(
            shots?.status === "off" ? "off" : urls.length ? "found" : "none"
          );
        recomputeImages();
      }
    } catch (error) {
      console.warn(
        "[SDL] refresh shots failed:",
        (error as Error | null)?.message ?? error
      );
      if (stillCurrent()) toastShotsFailed(pluginErrorMessage(error));
    }
    if (stillCurrent()) actions?.toast(t("modal.refreshed"));
  } catch (error) {
    if (!stillCurrent()) return;
    actions?.toast(
      t("modal.refreshFailed", {
        message: pluginErrorMessage(error),
      }),
      { variant: "danger" }
    );
  }
}

/**
 * Registers the callbacks the modal, its action row and its search panel need.
 * Called once at startup, after `main.ts` has defined the actions.
 */
export function installModalController(next: ModalActions): void {
  actions = next;

  setSceneModalHandlers({
    onClose: closeModal,
    onPrev: () => modalNavStep(-1),
    onNext: () => modalNavStep(1),
  });

  setSceneActionHandlers({
    search: () => requestModalSearch(),
    ignore: () => {
      const item = currentItem();
      if (item) actions?.ignore(item);
    },
    want: () => {
      const item = currentItem();
      if (item) actions?.want(item);
    },
    wanted: () => currentDecisionKind() === "wanted",
    ignored: () => currentDecisionKind() === "ignored",
    refresh: refreshCurrentScene,
  });

  setSearchPanelHandlers({
    toast: (text, options) => actions?.toast(text, options),
  });
}
