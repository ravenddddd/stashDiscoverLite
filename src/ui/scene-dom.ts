/**
 * The DOM scene card, its table sibling and the grid layout pass.
 *
 * These are the upstream renderers that the Discover page still builds (it
 * decorates the returned nodes), reached through `window.SDR` from the lazy
 * bundle. The performer/studio tab now renders React cards instead; the two
 * share nothing but the class names.
 *
 * The pragma stays until the Discover page is split: these functions take the
 * page's loose item shape, and typing them means typing that page first. The
 * `ctx` argument is the seam — the page passes its zoom and local performer
 * map, so nothing here reads the tab's session state.
 */
import { type ModalItem, openModal } from "@/features/modal/controller";
import { isItemIgnored } from "@/features/tab/data/sources";
import { boxSceneUrl } from "@/lib/box-url";
import { localDateStr } from "@/lib/dates";
import { formatDuration } from "@/lib/format";
import { localImage } from "@/lib/image-cache";
import { appUrl } from "@/lib/url";

/** A performer as a scene carries it. */
interface ScenePerformer {
  id?: string | number;
  name?: string | null;
}

/** A tag as a scene carries it. */
interface SceneTag {
  name?: string | null;
}

/** The scene fields the card and table render. */
interface Scene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  details?: string | null;
  release_date?: string | null;
  duration?: number | null;
  studio?: { name?: string | null } | null;
  performers?: Array<{ performer?: ScenePerformer | null } | null> | null;
  tags?: Array<SceneTag | null> | null;
  [key: string]: unknown;
}

/** The page's item shape: a box scene plus where it came from. */
interface PageItem {
  endpoint: string;
  boxName?: string;
  scene: Scene;
  images?: Array<{ url?: string | null } | null> | null;
  [key: string]: unknown;
}

/** What the page passes as view state. */
interface CardCtx {
  zoom?: number;
  queryBoxes?: unknown[];
  localPerformerMaps?: Record<string, Record<string, { id?: string | number }>>;
  showIgnored?: boolean;
}

// Native SceneCardGrid zoom formula:
//   maxUsable = containerWidth - 30
//   cols      = ceil(maxUsable / zoomWidths[zoom])
//   cardWidth = maxUsable / cols - 10   (cards carry 5px margins → 10px gap)
const ZOOM_WIDTHS = [280, 340, 480, 640];

/**
 * Layout every rendered card grid (performer tab + discover page). Each grid
 * records its own zoom in data-zoom at render time, so one call — including
 * from the window resize handler — relayouts them all.
 */
export function layoutCardGrid(): void {
  document.querySelectorAll(".sdr-card-grid").forEach((grid) => {
    const cards = grid.querySelectorAll(".scene-card");
    // CSS grid containers (discover modules, narrow performer modal) size their
    // columns by track; clear any stale inline width and skip them.
    if (getComputedStyle(grid).display === "grid") {
      cards.forEach((card) => {
        (card as HTMLElement).style.width = "";
      });
      return;
    }
    // On a narrow screen the native Stash card is single-column and full width
    // (measured at ≤576: container − 10px); the old formula subtracted 30px.
    // Only the performer/studio tab reaches this branch — the discover page
    // grids are CSS grid and skipped above.
    const narrowNative =
      window.innerWidth <= 576 &&
      !grid.closest(".sdr-dp-page") &&
      !grid.closest(".sdr-dp-modal-scenes");
    let zoom = parseInt(grid.getAttribute("data-zoom") || "0", 10);
    if (Number.isNaN(zoom)) zoom = 0;
    let cardW = 0;
    if (narrowNative) {
      cardW = Math.max(120, grid.clientWidth - 10);
    } else {
      const maxUsable = Math.max(120, grid.clientWidth - 30);
      const baseWidth = ZOOM_WIDTHS[zoom] ?? ZOOM_WIDTHS[0] ?? 280;
      const cols = Math.max(1, Math.ceil(maxUsable / baseWidth));
      cardW = maxUsable / cols - 10;
    }
    cards.forEach((card) => {
      (card as HTMLElement).style.width = cardW + "px";
    });
  });
}

// ── List view — 1:1 native .table-list.scene-table (scene list table) ──
// Structure captured from the native scenes page list mode; themes apply
// automatically via native class names. No select-col (no bulk operations).
export function buildSceneTable(
  pageItems: PageItem[],
  ctx?: CardCtx
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "table-list scene-table sdr-scene-table";

  const table = document.createElement("table");
  table.className = "table table-striped table-bordered";

  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  (
    [
      ["cover_image", "Cover"],
      ["title", "Title"],
      ["date", "Date"],
      ["scene_code", "Studio Code"],
      ["duration", "Duration"],
      ["studio", "Studio"],
      ["performers", "Performers"],
      ["tags", "Tags"],
    ] as Array<[string, string]>
  ).forEach((col) => {
    const th = document.createElement("th");
    th.className = col[0] + "-head";
    th.textContent = col[1];
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  const borderRow = document.createElement("tr");
  const borderTh = document.createElement("th");
  borderTh.className = "border-row";
  borderTh.colSpan = 100;
  borderRow.appendChild(borderTh);
  thead.appendChild(borderRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  pageItems.forEach((item) => {
    tbody.appendChild(buildSceneRow(item, ctx));
  });
  table.appendChild(tbody);

  wrap.appendChild(table);
  return wrap;
}

// A cover uses the file the sync prefetch downloaded, and falls back to the
// source URL when there is none. No on-render download, no swap.
//
// Exported because the discover page reaches it through window.SDR for
// performer avatars and mini cards.
export function cacheImage(
  img: HTMLImageElement,
  url?: string | null,
  fallback?: string | null
): void {
  url = url || "";
  fallback = fallback || "";
  img.src = (url && localImage(url)) || url || fallback;
  if (fallback) {
    img.onerror = function () {
      if (this.src !== fallback) this.src = fallback;
    };
  }
}

function setCoverImage(
  img: HTMLImageElement,
  images: PageItem["images"]
): void {
  const list = (images || [])
    .map((i) => i?.url)
    .filter((u) => typeof u === "string" && u);
  cacheImage(img, list[0] || "", "");
}

function buildSceneRow(item: PageItem, ctx?: CardCtx): HTMLTableRowElement {
  const st = ctx || {};
  const sc = item.scene;
  const tr = document.createElement("tr");

  // Cover — click opens the same detail modal as grid cards
  const coverTd = document.createElement("td");
  coverTd.className = "cover_image-data";
  const coverLink = document.createElement("a");
  coverLink.href = "javascript:void(0)";
  coverLink.onclick = () => {
    openModal(item as unknown as ModalItem, tr);
  };
  if (item.images && item.images.length > 0) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.className = "image-thumbnail";
    img.alt = sc.title || sc.code || "";
    setCoverImage(img, item.images);
    coverLink.appendChild(img);
  }
  coverTd.appendChild(coverLink);
  tr.appendChild(coverTd);

  // Title — opens the stash-box scene page in a new tab (does NOT open the modal)
  const titleTd = document.createElement("td");
  titleTd.className = "title-data";
  const titleLink = document.createElement("a");
  titleLink.href = boxSceneUrl(item.endpoint, String(sc.id));
  titleLink.target = "_blank";
  titleLink.rel = "noopener noreferrer";
  titleLink.title = sc.title || sc.code || "";
  const titleSpan = document.createElement("span");
  titleSpan.className = "ellips-data";
  titleSpan.textContent = sc.title || sc.code || "Untitled";
  titleLink.appendChild(titleSpan);
  titleTd.appendChild(titleLink);
  // The list view has no cover badge, so the ignored marker goes after the
  // title text.
  if (
    st.showIgnored &&
    isItemIgnored(item as unknown as Parameters<typeof isItemIgnored>[0])
  ) {
    const ignTag = document.createElement("span");
    ignTag.className = "sdr-row-ignored";
    ignTag.textContent = "Ignored";
    titleTd.appendChild(ignTag);
  }
  tr.appendChild(titleTd);

  // Date / studio code / duration — plain cells
  const dateTd = document.createElement("td");
  dateTd.className = "date-data";
  dateTd.textContent = sc.release_date || "";
  tr.appendChild(dateTd);

  const codeTd = document.createElement("td");
  codeTd.className = "scene_code-data";
  codeTd.textContent = sc.code || "";
  tr.appendChild(codeTd);

  const durTd = document.createElement("td");
  durTd.className = "duration-data";
  durTd.textContent = sc.duration ? formatDuration(sc.duration) : "";
  tr.appendChild(durTd);

  // Studio — plain ellips-data (plugin rows have no filter-target pages)
  const studioTd = document.createElement("td");
  studioTd.className = "studio-data";
  if (sc.studio?.name) {
    const studioSpan = document.createElement("span");
    studioSpan.className = "ellips-data";
    studioSpan.textContent = sc.studio.name;
    studioTd.appendChild(studioSpan);
  }
  tr.appendChild(studioTd);

  // Performers — native comma-list, plain <li><span> (no filter links)
  const perfTd = document.createElement("td");
  perfTd.className = "performers-data";
  const perfUl = document.createElement("ul");
  perfUl.className = "comma-list overflowable";
  (sc.performers || []).forEach((p) => {
    const name = p?.performer?.name || "";
    if (!name) return;
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = name;
    li.appendChild(span);
    perfUl.appendChild(li);
  });
  perfTd.appendChild(perfUl);
  tr.appendChild(perfTd);

  // Tags — same comma-list structure
  const tagTd = document.createElement("td");
  tagTd.className = "tags-data";
  const tagUl = document.createElement("ul");
  tagUl.className = "comma-list overflowable";
  (sc.tags || []).forEach((t) => {
    const name = t?.name || "";
    if (!name) return;
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = name;
    li.appendChild(span);
    tagUl.appendChild(li);
  });
  tagTd.appendChild(tagUl);
  tr.appendChild(tagTd);

  return tr;
}

// The card's two DOM-only parts, kept as reusable builders so a React card
// can host them in slots instead of re-implementing image fallback and hover
// popovers.
function renderCardCover(container: HTMLElement, item: PageItem): void {
  container.innerHTML = "";
  if (!item.images?.length) return;
  const sc = item.scene || {};
  const img = document.createElement("img");
  img.className = "scene-card-preview-image";
  img.loading = "lazy";
  img.alt = sc.title || sc.code || "";
  setCoverImage(img, item.images);
  container.appendChild(img);
}

function renderCardPopovers(
  container: HTMLElement,
  item: PageItem,
  st: CardCtx
): void {
  const sc = item.scene || {};
  const performers = (sc.performers || [])
    .map((p) => p?.performer)
    .filter(Boolean) as ScenePerformer[];
  const tags = (sc.tags || []).filter(Boolean) as SceneTag[];
  if (!(performers.length > 0 || tags.length > 0)) return;

  container.appendChild(document.createElement("hr"));
  const popovers = document.createElement("div");
  popovers.setAttribute("role", "group");
  popovers.className = "card-popovers btn-group";

  if (tags.length > 0) {
    const tagCount = document.createElement("div");
    tagCount.className = "tag-count";
    const tagBtn = document.createElement("button");
    tagBtn.type = "button";
    tagBtn.className = "minimal btn btn-primary";
    tagBtn.title = "Tags";
    tagBtn.innerHTML = SDR_ICON_TAG + "<span>" + tags.length + "</span>";
    attachHoverPopover(tagBtn, () => buildTagPopoverContent(tags));
    tagCount.appendChild(tagBtn);
    popovers.appendChild(tagCount);
  }

  if (performers.length > 0) {
    const perfCount = document.createElement("div");
    perfCount.className = "performer-count";
    const perfBtn = document.createElement("button");
    perfBtn.type = "button";
    perfBtn.className = "minimal btn btn-primary";
    perfBtn.title = "Performers";
    perfBtn.innerHTML =
      SDR_ICON_USER + "<span>" + performers.length + "</span>";
    attachHoverPopover(perfBtn, () =>
      buildPerformerPopoverContent(
        performers,
        item.endpoint,
        st.localPerformerMaps
      )
    );
    perfCount.appendChild(perfBtn);
    popovers.appendChild(perfCount);
  }

  container.appendChild(popovers);
}

/**
 * ctx: view state — { zoom, queryBoxes, localPerformerMaps, showIgnored }.
 * The discover page passes its own; the tab's React card does not use this.
 */
export function buildSceneCard(
  item: PageItem,
  _idx?: number,
  ctx?: CardCtx
): HTMLElement {
  const st = ctx || {};
  const sc = item.scene;

  // Native Stash grid-card structure (themes apply automatically):
  //   .scene-card.grid-card.card > .video-section (.scene-card-preview +
  //   .studio-overlay + .scene-specs-overlay) + .card-section (title/date/desc)
  const card = document.createElement("div");
  card.className =
    "scene-card zoom-" + (st.zoom || 0) + " grid-card card sdr-scene-card";

  const videoSection = document.createElement("div");
  videoSection.className = "video-section thumbnail-section";

  const preview = document.createElement("div");
  preview.className = "scene-card-preview";

  renderCardCover(preview, item);

  // Box source pill — bottom-left corner (native has no fixed content there),
  // only meaningful with multiple stash-boxes. It hangs off .thumbnail-section
  // rather than .scene-card-preview because the community "NSFW blur" plugin
  // blurs the preview subtree, badge text included.
  if ((st.queryBoxes || []).length > 1) {
    const boxBadge = document.createElement("span");
    boxBadge.className = "sdr-overlay-box";
    boxBadge.textContent = item.boxName || "";
    videoSection.appendChild(boxBadge);
  }

  // "Ignored" badge: only while the page is showing ignored scenes on
  // purpose; otherwise the user thinks the ignore did not work. Placed before
  // the preview badge — CSS pushes that one down a line so they never overlap.
  const shownIgnored = !!(
    st.showIgnored &&
    isItemIgnored(item as unknown as Parameters<typeof isItemIgnored>[0])
  );
  if (shownIgnored) {
    const ignBadge = document.createElement("span");
    ignBadge.className = "sdr-overlay-ignored";
    ignBadge.textContent = "Ignored";
    videoSection.appendChild(ignBadge);
  }

  // Preview pill for future-dated scenes — top-left corner
  if (sc.release_date && sc.release_date > localDateStr(new Date())) {
    const prevBadge = document.createElement("span");
    prevBadge.className = "sdr-overlay-preview";
    prevBadge.textContent = "Preview";
    videoSection.appendChild(prevBadge);
  }

  videoSection.appendChild(preview);

  // Studio name — top-right (native .studio-overlay)
  if (sc.studio?.name) {
    const studioEl = document.createElement("div");
    studioEl.className = "studio-overlay";
    const studioLink = document.createElement("a");
    studioLink.href = "javascript:void(0)";
    studioLink.textContent = sc.studio.name;
    studioEl.appendChild(studioLink);
    videoSection.appendChild(studioEl);
  }

  // Duration — bottom-right (native .scene-specs-overlay)
  if (sc.duration) {
    const specs = document.createElement("div");
    specs.className = "scene-specs-overlay";
    const dur = document.createElement("span");
    dur.className = "overlay-duration";
    dur.textContent = formatDuration(sc.duration);
    specs.appendChild(dur);
    videoSection.appendChild(specs);
  }

  card.appendChild(videoSection);

  // Below cover: title / date / intro (native .card-section layout)
  const cardSection = document.createElement("div");
  cardSection.className = "card-section";

  const title = document.createElement("h5");
  title.className = "card-section-title flex-aligned";
  const titleText = document.createElement("div");
  titleText.className = "TruncatedText";
  // Line count comes from the plugin stylesheet (two lines by default, one on
  // a narrow discover screen): media queries cannot override inline styles.
  titleText.textContent = sc.title || sc.code || "Untitled";
  title.appendChild(titleText);
  cardSection.appendChild(title);

  const details = document.createElement("div");
  details.className = "scene-card__details";

  if (sc.release_date) {
    const date = document.createElement("span");
    date.className = "scene-card__date";
    date.textContent = sc.release_date;
    details.appendChild(date);
  }

  if (sc.details) {
    const desc = document.createElement("div");
    desc.className = "TruncatedText scene-card__description";
    desc.textContent = sc.details;
    details.appendChild(desc);
  }

  cardSection.appendChild(details);

  // Native-style popover badges below the text: tag count + performer count
  renderCardPopovers(cardSection, item, st);

  card.appendChild(cardSection);

  card.onclick = () => {
    openModal(item as unknown as ModalItem, card);
  };
  return card;
}

// ─── Hover popovers on card badges (mimics native .hover-popover-content) ──

const SDR_ICON_TAG =
  '<svg data-prefix="fas" data-icon="tag" class="svg-inline--fa fa-tag fa-icon" role="img" viewBox="0 0 512 512" aria-hidden="true">' +
  '<path fill="currentColor" d="M32.5 96l0 149.5c0 17 6.7 33.3 18.7 45.3l192 192c25 25 65.5 25 90.5 0L483.2 333.3c25-25 25-65.5 0-90.5l-192-192C279.2 38.7 263 32 246 32L96.5 32c-35.3 0-64 28.7-64 64zm112 16a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"></path></svg>';
const SDR_ICON_USER =
  '<svg data-prefix="fas" data-icon="user" class="svg-inline--fa fa-user fa-icon" role="img" viewBox="0 0 448 512" aria-hidden="true">' +
  '<path fill="currentColor" d="M224 248a120 120 0 1 0 0-240 120 120 0 1 0 0 240zm-29.7 56C95.8 304 16 383.8 16 482.3 16 498.7 29.3 512 45.7 512l356.6 0c16.4 0 29.7-13.3 29.7-29.7 0-98.5-79.8-178.3-178.3-178.3l-59.4 0z"></path></svg>';

// Show a hover-only popover under `el`; `buildContent()` returns a Node.
// The popover is hoverable (the mouse can rest on it without hiding) but fully
// inert — clicks are swallowed so the scene modal never opens.
function attachHoverPopover(el: HTMLElement, buildContent: () => Node): void {
  let pop: HTMLDivElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  function show() {
    clearTimeout(hideTimer ?? undefined);
    if (pop?.parentNode) return;
    pop = document.createElement("div");
    pop.className = "popover hover-popover-content bs-popover-bottom show";
    pop.setAttribute("role", "tooltip");
    // Hoverable so the popover stays visible while the mouse is on it,
    // but no interaction is possible (display-only, never clickable)
    pop.style.pointerEvents = "auto";
    pop.style.cursor = "default";
    const arrow = document.createElement("div");
    arrow.className = "arrow";
    // Bootstrap's .arrow has no `left` and `margin: 0 .5rem` → it sits on
    // the left edge; center it on the popover's top edge instead
    arrow.style.left = "50%";
    arrow.style.margin = "0";
    arrow.style.transform = "translateX(-50%)";
    pop.appendChild(arrow);
    // Native hover popovers wrap content in .popover-body (padding, themed text)
    const body = document.createElement("div");
    body.className = "popover-body";
    body.appendChild(buildContent());
    pop.appendChild(body);
    document.body.appendChild(pop);

    const r = el.getBoundingClientRect();
    const pw = pop.offsetWidth;
    let left = r.left + r.width / 2 - pw / 2 + window.scrollX;
    left = Math.max(
      8,
      Math.min(
        left,
        window.scrollX + document.documentElement.clientWidth - pw - 8
      )
    );
    pop.style.left = left + "px";
    pop.style.top = r.bottom + window.scrollY + 6 + "px";

    // Keep the popover open while the mouse rests on it; the 150ms grace
    // period in hide() covers the badge → popover crossing
    pop.addEventListener("mouseenter", () => {
      clearTimeout(hideTimer ?? undefined);
    });
    pop.addEventListener("mouseleave", hide);
    pop.addEventListener("click", (e) => {
      e.stopPropagation();
    });
  }

  function hide() {
    clearTimeout(hideTimer ?? undefined);
    hideTimer = setTimeout(() => {
      if (pop?.parentNode) pop.parentNode.removeChild(pop);
      pop = null;
    }, 150);
  }

  el.addEventListener("mouseenter", show);
  el.addEventListener("mouseleave", hide);
  // Badge clicks must not open the scene modal
  el.addEventListener("click", (e) => {
    e.stopPropagation();
  });
}

function buildTagPopoverContent(tags: SceneTag[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  tags.forEach((t) => {
    const span = document.createElement("span");
    span.className = "tag-item tag-link badge badge-secondary";
    span.textContent = t.name || "";
    frag.appendChild(span);
  });
  return frag;
}

function buildPerformerPopoverContent(
  performers: ScenePerformer[],
  endpoint: string,
  localMaps?: CardCtx["localPerformerMaps"]
): DocumentFragment {
  const frag = document.createDocumentFragment();
  const localMap = localMaps?.[(endpoint || "").toLowerCase()] || {};

  const local: Array<{
    p: ScenePerformer;
    lp: { id?: string | number };
  }> = [];
  const remote: ScenePerformer[] = [];
  performers.forEach((p) => {
    const lp = localMap[String(p.id).toLowerCase()];
    if (lp) local.push({ p: p, lp: lp });
    else remote.push(p);
  });

  function localRow(p: ScenePerformer, lp: { id?: string | number }) {
    const row = document.createElement("div");
    row.className = "performer-tag-container row";
    const imgWrap = document.createElement("div");
    imgWrap.className = "performer-tag col m-auto zoom-2";
    const img = document.createElement("img");
    img.className = "image-thumbnail";
    img.alt = p.name || "";
    img.src = appUrl("/performer/" + lp.id + "/image");
    imgWrap.appendChild(img);
    row.appendChild(imgWrap);
    const name = document.createElement("span");
    name.className = "tag-item tag-link d-block badge badge-secondary";
    name.textContent = p.name || "";
    row.appendChild(name);
    return row;
  }

  function remoteRow(p: ScenePerformer) {
    const name = document.createElement("span");
    // No d-block: names flow side by side like the native tag popover badges
    name.className = "tag-item tag-link badge badge-secondary";
    name.textContent = p.name || "";
    return name;
  }

  // Local performers first (avatar + name), then non-local (name only)
  local.forEach((x) => {
    frag.appendChild(localRow(x.p, x.lp));
  });
  remote.forEach((p) => {
    frag.appendChild(remoteRow(p));
  });
  return frag;
}
