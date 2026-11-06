/**
 * The scene modal's lifecycle, moved out of `main.ts`.
 *
 * Opening a scene: build the slide list, mount the frame, fetch the catalog
 * detail and the r18 shots, and keep pagination working across the cards that
 * launched it. Closing releases the history entry the back button uses.
 *
 * The only things this module cannot own are the three actions the modal's
 * footer performs — they touch the tab and the ignore store, and are handed in
 * by `installModalController`.
 */
import { catalogScene, sceneShots } from "@/api/catalog";
import { catalogRowToScene } from "@/features/tab/data/catalog-tab";
import { SCENE_VIEWED_EVENT } from "@/constants";
import { brandNameForEndpoint } from "@/features/tab/data/sources";
import { sessionState } from "@/features/tab/state/session";
import { discoverTabRequested } from "@/features/tab/route";
import { activateTab } from "@/features/tab/ui/inject";
import { dedupeUrls } from "@/lib/format";
import { probeUrl } from "@/lib/image-probe";
import { modalBack } from "@/lib/modal-back";
import {
  IMG_FAIL_RETRY,
  clearImgFail,
  imgFailTs,
  imgFailed,
  markImgFailed,
} from "@/stores/image-fail";
import {
  carouselState,
  resetCarousel,
  setCarouselImages,
  setCarouselShots,
} from "./carousel-state";
import {
  openModalSearch,
  requestModalSearch,
  updateModalSearchScene,
} from "./search-state";
import { setSceneActionHandlers } from "./ui/actions";
import { mountCarousel, unmountCarousel } from "./ui/carousel";
import {
  mountModalDetails,
  setModalDetails,
  unmountModalDetails,
} from "./ui/details";
import {
  closeSceneModal,
  mountSceneModal,
  openSceneModal,
  placeSceneModalNav,
  setSceneModalHandlers,
  setSceneModalTitle,
} from "./ui/scene-modal";
import {
  mountSearchPanel,
  setSearchPanelHandlers,
  unmountSearchPanel,
} from "./ui/search-panel";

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
  /** The footer's "open on source" action, owned by `main.ts`. */
  openOnSource(item: ModalItem): void;
  /** The footer's "ignore" action, which also repaints the tab. */
  ignore(item: ModalItem): void;
  toast(text: string): void;
}

interface NavEntry {
  item: ModalItem;
  el: Element;
}

let actions: ModalActions | null = null;

let backId = 0;
let galleryDone = false;
let gallerySeq = 0;
let listProbed: Promise<unknown> | null = null;
let keep: string[] = [];
let extra: string[] = [];
let nav: { list: NavEntry[]; idx: number } = { list: [], idx: -1 };
let modalSeq = 0;
const preloaded: Record<string, true> = Object.create(null);
/** The entity page we must return to after closing, when the Discover tab was
 *  the live view. See `scheduleTabRestore`. */
let restoreTabPath: string | null = null;
let bodyBuildSeq = 0;

function currentItem(): ModalItem | null {
  return (sessionState.modal as ModalItem | null) ?? null;
}

function itemOf(node: Element): ModalItem | null {
  const item = (node as unknown as { __sdrItem?: ModalItem }).__sdrItem;
  return item?.scene ? item : null;
}

/**
 * The pages the modal can step through are the sibling cards in the same
 * container. Cards and table rows both carry `__sdrItem`, so the performer tab,
 * studio tab, discover page and performer modal all work without knowing about
 * this.
 */
function collectNav(anchor: Element | null): void {
  nav = { list: [], idx: -1 };
  if (!anchor?.closest) return;
  const host =
    anchor.closest(".sdr-card-grid") ??
    anchor.closest(".sdr-scene-table") ??
    anchor.closest("tbody");
  if (!host) return;

  const nodes = host.querySelectorAll(".sdr-scene-card, tr");
  const list: NavEntry[] = [];
  let idx = -1;
  for (const node of nodes) {
    const item = itemOf(node);
    if (!item) continue;
    if (node === anchor || node.contains(anchor)) idx = list.length;
    list.push({ item, el: node });
  }
  nav = { list, idx };
}

/** Returns true when the move happened (the key press is then consumed). */
export function modalNavStep(delta: number): boolean {
  if (!nav.list.length || nav.idx < 0) return false;
  const target = nav.idx + delta;
  // First version stops at the ends: crossing pages needs the pager and filter
  // state, which is a much wider change.
  if (target < 0 || target >= nav.list.length) return false;
  const entry = nav.list[target];
  if (!entry) return false;
  openModal(entry.item, entry.el);
  // Flipping past a card counts as viewing it. The click path marks it on
  // click; this event is what the discover page listens to.
  try {
    document.dispatchEvent(
      new CustomEvent(SCENE_VIEWED_EVENT, {
        detail: { item: entry.item, el: entry.el },
        bubbles: true,
      })
    );
  } catch {
    // Dispatch failures are cosmetic; the modal has already moved.
  }
  return true;
}

export function openModal(
  item: ModalItem,
  anchor: Element | null = null
): void {
  const seq = ++modalSeq;
  sessionState.modal = item;
  sessionState.modalDetail = null;
  restoreTabPath = discoverTabRequested(window.location.search)
    ? window.location.pathname
    : null;
  collectNav(anchor);

  const list = (item.images ?? [])
    .map((image) => image?.url)
    .filter((url): url is string => typeof url === "string" && !!url);
  galleryDone = false;
  gallerySeq = seq;
  keep = [];
  extra = [];

  // A hotlinked image can be refused or just slow: show a static fallback
  // first, then probe each one and add what actually loads.
  const initial = list[0] ?? "";
  resetCarousel(initial ? [initial] : []);
  // The backend records "none" (queried, empty) and "nosource" (nothing it
  // can query) on the row. Either is a known "no screenshots", so the badge
  // is part of the first frame; otherwise the store call decides.
  const cachedShots = item.shotsStatus ?? "";
  setCarouselShots(
    cachedShots === "none" || cachedShots === "nosource" ? "none" : "unknown"
  );
  // The hero only sets a background for the current slide; preloading starts
  // every request at once so flipping does not wait.
  preloadImages(list);
  keep = carouselState.images.slice();

  mountSceneModal();
  openSceneModal({
    index: nav.idx,
    count: nav.list.length,
    title: (item.scene.title || item.scene.code) ?? "",
    label: brandNameForEndpoint(String(item.endpoint ?? "")),
  });

  // Navigating reuses the same history entry; otherwise every step would push
  // one and the back button would walk a stack.
  if (backId) {
    if (!modalBack.rebind(backId, closeModal)) {
      backId = modalBack.hold(closeModal);
    }
  } else {
    backId = modalBack.hold(closeModal);
  }

  const addKeep = (url: string) => {
    if (seq !== modalSeq) return;
    if (keep.includes(url)) return;
    keep = list.filter(
      (candidate) => candidate === url || keep.includes(candidate)
    );
    recomputeImages();
  };

  const probes = list.map((url) => {
    if (url === initial) return Promise.resolve();
    // A failure seen within the retry window is skipped; an older one may have
    // been transient.
    const failedAt = imgFailTs(url);
    if (failedAt && Date.now() - failedAt < IMG_FAIL_RETRY) {
      return Promise.resolve();
    }
    return probeUrl(url, 15_000).then((status) => {
      if (status === "ok") {
        clearImgFail(url);
        if (seq === modalSeq) addKeep(url);
      } else if (status === "error") {
        markImgFailed(url);
      }
      // "timeout" is only slow, not failed: no negative cache.
    });
  });
  // Let the detail merge after four seconds; slow probes keep running and add
  // their images when they finish.
  listProbed = Promise.race([
    Promise.all(probes),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);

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
      const detail = row
        ? {
            scene: catalogRowToScene(row),
            images: (row.images ?? []).map((url) => ({
              url,
              type: "image",
            })),
          }
        : { scene: item.scene, images: item.images ?? [] };
      sessionState.modalDetail = detail;
      const scene = detail.scene as ModalScene;
      setModalDetails(sessionState.modal, scene);
      setSceneModalTitle(String(scene.title || scene.code || ""));
      updateModalSearchScene(scene);
      probeGallery(detail, item);
    })
    .catch((error: unknown) => {
      if (seq !== modalSeq) return;
      console.warn(
        "[SDR] catalog scene read failed:",
        (error as Error | null)?.message ?? error
      );
      // A failed read must not leave the modal without a gallery.
      probeGallery({ scene: item.scene, images: item.images ?? [] }, item);
    });
}

export function closeModal(): void {
  unmountModalDetails();
  unmountCarousel();
  closeSceneModal();
  // Pop the history entry we pushed (the back-key path skips this).
  if (backId) {
    modalBack.release(backId);
    backId = 0;
  }
  sessionState.modal = null;
  sessionState.modalDetail = null;
  nav = { list: [], idx: -1 };
  scheduleTabRestore();
}

/**
 * Closing the modal pops the history entry it pushed. Stash's router does not
 * know the `?tab=discover` marker (it only exists in the URL), so on the
 * resulting popstate it rewrites the address to its own idea of the page —
 * `/performers/1/scenes?sortby=date`. Put the marker and the pane back once the
 * router has settled; the retries cover a late render replacing it again.
 */
function scheduleTabRestore(): void {
  const path = restoreTabPath;
  restoreTabPath = null;
  if (!path) return;
  let attempts = 0;
  const tick = () => {
    // Stash's canonical URL adds the native tab segment (`/performers/1/scenes`),
    // so compare the entity prefix rather than the exact path.
    const here = window.location.pathname;
    if (here !== path && !here.startsWith(`${path}/`)) return;
    const link = document.querySelector(".sdr-nav-link");
    if (
      discoverTabRequested(window.location.search) &&
      link?.classList.contains("active")
    ) {
      return; // already back on the Discover tab
    }
    activateTab();
    attempts += 1;
    if (attempts < 3) window.setTimeout(tick, 250);
  };
  window.setTimeout(tick, 50);
}

/** The body sections, built by `main.ts`'s data shapes but owned here. */
function buildBody(body: HTMLElement, item: ModalItem): void {
  // Clearing the sections drops the dialog to header+footer until the fresh
  // React roots render (one frame). Reserve the previous height until the
  // carousel has actually mounted, so a flip does not flash the dialog short.
  const reserved = body.offsetHeight;
  const buildId = String(++bodyBuildSeq);
  if (reserved > 0) body.style.minHeight = `${reserved}px`;
  body.dataset.sdrBuild = buildId;
  const releaseReserve = () => {
    if (body.dataset.sdrBuild !== buildId) return;
    body.style.minHeight = "";
    delete body.dataset.sdrBuild;
  };
  const observer =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
          if (!body.querySelector(".sdr-carousel")) return;
          observer?.disconnect();
          requestAnimationFrame(releaseReserve);
        })
      : null;
  observer?.observe(body, { childList: true, subtree: true });
  window.setTimeout(releaseReserve, 800);

  unmountModalDetails();
  unmountCarousel();
  unmountSearchPanel();
  body.replaceChildren();

  const carouselSection = document.createElement("div");
  carouselSection.className = "sdr-modal-section";
  carouselSection.style.padding = "0";
  const carouselHost = document.createElement("div");
  carouselSection.appendChild(carouselHost);
  mountCarousel(carouselHost);
  body.appendChild(carouselSection);

  const details = document.createElement("div");
  details.className = "sdr-modal-section";
  body.appendChild(details);
  setModalDetails(item, item.scene);
  mountModalDetails(details);

  openModalSearch(item, item.scene);
  const searchSection = document.createElement("div");
  searchSection.className = "sdr-modal-section";
  searchSection.setAttribute("data-sdr-search", "");
  const searchHost = document.createElement("div");
  searchSection.appendChild(searchHost);
  mountSearchPanel(searchHost);
  body.appendChild(searchSection);

  // A flip keeps the dialog (and its scroll container) alive; without this the
  // new scene opens at the old scroll position, usually halfway down the
  // details with the cover out of view.
  const scroller = body.closest<HTMLElement>(".modal-body");
  if (scroller) scroller.scrollTop = 0;
}

function recomputeImages(): void {
  if (!sessionState.modal) return;
  const merged = dedupeUrls(keep.concat(extra));
  if (!merged.length) return;
  if (merged.join("|") === carouselState.images.join("|")) return;
  setCarouselImages(merged);
  preloadImages(merged);
  placeSceneModalNav();
}

/** One `Image` per URL: the whole gallery is requested when the modal opens. */
function preloadImages(urls: readonly string[]): void {
  for (const url of urls) {
    if (!url || preloaded[url]) continue;
    preloaded[url] = true;
    const image = new Image();
    image.src = url;
  }
}

interface SceneDetail {
  scene: unknown;
  images: Array<{ url?: string | null } | null>;
}

/**
 * Screenshot URLs come from the backend: it maps the scene's r18.dev link to
 * its JSON endpoint, fetches it on the Stash host and caches the result on the
 * scene row. Nothing is derived from the code or enumerated here.
 */
function probeGallery(detail: SceneDetail, item: ModalItem): void {
  if (galleryDone) return;
  galleryDone = true;
  const mySeq = gallerySeq;

  // Images already known to fail stay out of the carousel.
  const boxUrls = (detail.images ?? [])
    .map((image) => image?.url ?? "")
    .filter((url) => url && !imgFailed(url));
  extra = dedupeUrls(extra.concat(boxUrls));

  const flush = () => {
    if (mySeq !== gallerySeq) return;
    (listProbed ?? Promise.resolve()).then(() => {
      if (mySeq !== gallerySeq) return;
      recomputeImages();
    });
  };

  const sceneId = item.scene.id;
  if (sceneId === undefined || sceneId === null || !item.endpoint) {
    flush();
    return;
  }

  sceneShots(String(item.endpoint), String(sceneId))
    .then((result) => {
      if (mySeq !== gallerySeq) return;
      // Remember the verdict on the item: the next open of the same scene
      // starts with the right badge instead of waiting again.
      if (result?.status) item.shotsStatus = result.status;
      const urls = result?.urls ?? [];
      if (urls.length) {
        extra = dedupeUrls(extra.concat(urls));
        setCarouselShots("found");
      } else if (result?.status === "none") {
        setCarouselShots("none");
      }
      flush();
    })
    .catch((error: unknown) => {
      if (mySeq !== gallerySeq) return;
      console.warn(
        "[SDR] shot fetch failed:",
        (error as Error | null)?.message ?? error
      );
      flush();
    });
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
    mountBody: (body) => {
      const item = currentItem();
      if (item) buildBody(body, item);
    },
  });

  setSceneActionHandlers({
    open: () => {
      const item = currentItem();
      if (item) actions?.openOnSource(item);
    },
    search: () => requestModalSearch(),
    ignore: () => {
      const item = currentItem();
      if (item) actions?.ignore(item);
    },
  });

  setSearchPanelHandlers({ toast: (text) => actions?.toast(text) });
}
