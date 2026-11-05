// @ts-nocheck -- temporary
/**
 * The plugin's main bundle.
 *
 * This is the upstream stashDiscover body with its IIFE removed: esbuild now
 * supplies the wrapper, and typing everything at once would be a rewrite rather
 * than the incremental move this repository is doing. Sections leave this file
 * for typed modules under src/lib, src/api, src/data and src/ui; when the last
 * one has left, the `@ts-nocheck` and the Biome exclusion both go.
 *
 * legacy/stashDiscover-ravend.js stays as the untouched upstream reference for
 * the sections that have not moved yet.
 */
import { installIntlBridge, isZh, t, tc } from "./lib/i18n";
import { boxErrText, sdrError } from "./lib/errors";
import {

  BOX_TIMEOUT_MS,






} from "./lib/http";
import {
  localDateStr,
  pad,
  previewCutoffDate,
  recentCutoffDate,
} from "./lib/dates";
import { appUrl } from "./lib/url";
import {


  dedupeUrls,


  formatDuration,


} from "./lib/format";
import { copyText } from "./lib/dom";
import {
  CATALOG_SYNCED_EVENT,
  PLUGIN_ID,
  PLUGIN_VERSION,
  SCENE_SAVED_EVENT,
  SCENE_VIEWED_EVENT,
} from "./constants";
import { boxKey, getStashBoxes } from "./config/boxes";
import { getPluginSettings } from "./config/settings";
import { sessionState as _state } from "./features/tab/state/session";
import { dpIgnore, ignoreScene } from "./stores/ignore";
import {
  installStoreSync,
  storeBridge,
  whenStoreReady,
} from "./stores/server-store";
import {
  dpCachedUnread,
  dpPollFollowed,
  notifyMuted,
} from "./stores/follow-poll";
import {
  IMG_FAIL_RETRY,
  clearAllImgFail,
  clearImgFail,
  imgFailMap,
  imgFailTs,
  imgFailed,
  markImgFailed,
  riskyFirst,
} from "./stores/image-fail";
import { callGQL } from "./api/stash";
import {
  callBoxGQL,
  callBoxPerformerList,
  callBoxSceneList,
} from "./api/boxes";
import { BOX_SCENE_DETAIL_FIELDS, BOX_SCENE_FIELDS } from "./api/box-fields";
import { countryCodeOf, regionName } from "./lib/region";
import {


  boxUrls,




} from "./data/performer-fields";
import { runCatalogSync } from "./sync/catalog-sync";
import { loadCatalogTab } from "./features/tab/data/catalog-tab";
import {
  brandNameForEndpoint,
  fetchBoxSceneDetail,
  getFilteredMissing,
  isItemIgnored,
} from "./features/tab/data/sources";
import { boxSceneUrl, boxWebBase } from "@/lib/box-url";
import { probeUrl } from "@/lib/image-probe";
import { bindOverlayClose, guardScrollChain } from "@/lib/overlay";
import {
  carouselState,
  publishCarousel,
  resetCarousel,
  setCarouselImages,
} from "@/features/modal/carousel-state";
import {
  mountCarousel,
  setCarouselHandlers,
  unmountCarousel,
} from "@/features/modal/ui/carousel";
import {
  closeSceneModal,
  mountSceneModal,
  openSceneModal,
  placeSceneModalNav,
  setSceneModalHandlers,
} from "@/features/modal/ui/scene-modal";
import {
  mountModalDetails,
  setModalDetails,
  setModalDetailsHandlers,
  unmountModalDetails,
} from "@/features/modal/ui/details";
import {
  DMM_MAX_IMAGES,
  contentIdFromR18Url,
  deriveContentId,
  dmmCacheEntry,
  dmmEnumerated,
  dmmJsonUrls,
} from "@/features/modal/dmm";
import {
  openModalSearch,
  pushSearchNotice,
  requestModalSearch,
  updateModalSearchScene,
} from "@/features/modal/search-state";
import {
  mountSceneActions,
  setSceneActionHandlers,
  unmountSceneActions,
} from "@/features/modal/ui/actions";
import {
  mountSearchPanel,
  setSearchPanelHandlers,
  unmountSearchPanel,
} from "@/features/modal/ui/search-panel";
import {
  closePerformerCard,
  mountPerformerCard,
  openPerformerCard,
  setPerformerCardHandlers,
} from "@/features/modal/ui/performer-card";
import { fetchPerformerProfile } from "@/features/modal/performer-profile";
import { pluginErrorMessage, runLocalizedOp } from "@/api/plugin-op";
import { sdrBanButton } from "@/ui/ban-button";
import {
  loadMissingScenes,
} from "./features/tab/controller";
import {
  boxRateLimiter as _boxRateLimiter,
  setTabDataRenderer,
} from "./features/tab/data/runtime";
import { ensureTabInjected, resetTabInjection } from "@/features/tab/ui/inject";
import { renderTabContent } from "@/features/tab/ui/render";
import { setTabViewHandlers } from "@/features/tab/state/tab-view";
import {


  isPerformerPath,
  isStudioPath,

  performerIdFrom,

  studioIdFrom,
} from "./features/tab/route";
import {
  selectionEnter as tabSelEnter,
  selectionHas as tabSelHas,
  selectionState as _tabSel,
  selectionToggle as tabSelToggle,
  setSelectionHandlers,
} from "./features/tab/selection";

/**
 * stashDiscover-ravend
 *
 * Adds a "Missing Scenes" tab to Stash performer pages. Discovers scenes
 * from configured stash-box instances that are NOT in the local library.
 *
 * stash-box GraphQL API:
 *   - queryScenes(input:{performers:{value:[id],modifier:INCLUDES},sort:DATE,direction:DESC})
 *   - scenes carry images[{url}] (covers + screenshots, flat array)
 *   - findScene(id) for full detail (director, production_date, urls.site, ...)
 *   - web URL = new URL(endpoint).origin + "/scenes/" + id
 *
 * Release windows:
 *   - recentDays: 0=unlimited, N=only scenes released within last N days
 *   - previewDays: -1=hide all future, 0=unlimited, N=only future within N days
 */

  // The plugin's identity and its events live in src/constants.ts.

  // ─── i18n ────────────────────────────────────────────────────────────────
  // Moved to src/lib/i18n.ts; the bridge is installed at the same point in
  // startup as before so the early UI still re-renders on the locale event.
  installIntlBridge();

  // ─── Server-side store ───────────────────────────────────────────────────
  // Decisions live on the host (doc/schema.md) and are mirrored into the
  // localStorage keys the rest of this file already reads. The load starts
  // now, before any tab is injected; if Python is missing it resolves as
  // "unavailable" and the plugin stays on localStorage.
  installStoreSync();
  var _storeHydrated = false;
  whenStoreReady().then(function () { _storeHydrated = true; });

  // A sync pass writes into the catalog; the tab reads it again so the cards
  // reflect what was just fetched instead of waiting for the next visit.
  window.addEventListener(CATALOG_SYNCED_EVENT, function () {
    if (_state.performerId) loadMissingScenes();
  });

  // The React pane calls back for the three things still owned here: opening
  // the modal, the DOM cover, and the grid layout pass.
  setTabViewHandlers({
    onCard: function (item, element) {
      if (_tabSel.on) tabSelToggle(item);
      else openModal(item, element);
    },
    afterLayout: function () {
      layoutCardGrid();
    },
    onSelectedChanged: function (item, selected, shiftKey) {
      if (!_tabSel.on) tabSelEnter();
      if (tabSelHas(item) !== selected) tabSelToggle(item);
      renderTabContent();
    },
  });

  // The data layer repaints through here; see features/tab/data/runtime.ts.
  setTabDataRenderer(renderTabContent);

  setModalDetailsHandlers({
    onPerformer: function (pill, item, performer) {
      showPerformerCard(pill, item, performer);
    },
    toast: function (text) { dpToast(text); },
  });

  setSceneModalHandlers({
    onClose: closeModal,
    onPrev: function () { return modalNavStep(-1); },
    onNext: function () { return modalNavStep(1); },
    mountBody: function (body) {
      if (_state.modal) buildModalBody(body, _state.modal);
    },
  });
  setCarouselHandlers({
    onFindShots: function () { startGalleryProbe(); },
  });
  setSceneActionHandlers({
    open: function () { if (_state.modal) handleOpenInBox(_state.modal); },
    search: function () { requestModalSearch(); },
    ignore: function () { if (_state.modal) toggleIgnoreScene(_state.modal); },
  });
  setPerformerCardHandlers({
    loadProfile: function (performerId) {
      if (!_state.modal) return Promise.resolve({ age: "", country: "" });
      return fetchPerformerProfile(_state.modal.box, performerId);
    },
  });
  setSearchPanelHandlers({
    toast: function (text) { dpToast(text); },
  });

  // Multi-select owns its state and DOM (src/features/tab/selection.ts); the
  // actions it cannot own are hooked up here.
  setSelectionHandlers({
    render: function () { renderTabContent(); },
    loadMissing: function () { loadMissingScenes(); },
    notice: function (text, kind) { showModalNotice(text, kind); },
    toast: function (text, options) { return dpToast(text, options); },
  });


  // ─── Box failures and 429 handling ───────────────────────────────────────
  // Moved to src/lib/errors.ts and src/lib/http.ts.

  // ─── Base URL (sub-path deployments) ─────────────────────────────────────
  // Moved to src/lib/url.ts.

  // ─── GraphQL helpers ─────────────────────────────────────────────────────
  // Moved to src/api/stash.ts and src/api/boxes.ts.

  // ─── ThePornDB REST adapter ──────────────────────────────────────────────
  // The box list functions live in src/api/boxes.ts.

  // ─── Config ───────────────────────────────────────────────────────────────
  // Moved to src/config/boxes.ts and src/config/settings.ts.

  // ─── Rate limiter (box queries) ──────────────────────────────────────────
  // Moved to src/features/tab/data/runtime.ts (boxRateLimiter).


  // ─── Date helpers (local calendar date, not UTC) ────────────────────────
  // Moved to src/lib/dates.ts.

  // ─── State ────────────────────────────────────────────────────────────────

  // The session state object lives in src/features/tab/state/session.ts.

  // ─── URL / page detection ─────────────────────────────────────────────────
  // Moved to src/features/tab/route.ts.

  // ─── Data loading ─────────────────────────────────────────────────────────
  // Moved to src/features/tab/data/{local,sources,paging}.ts.

  // ─── Tab injection ────────────────────────────────────────────────────────
  // Moved to src/features/tab/ui/inject.ts.

  // ─── Fallback state panel ─────────────────────────────────────────────────
  // Every non-content state (scanning / unreachable source / performer without a
  // linked stash-box ID / nothing left to discover) renders as one panel instead
  // of bare text, so the tab never just looks frozen.  Convention: solid buttons
  // are actions, outlined chips are status.

  function openBoxPerformer(box) {
    var sid = _state.boxStashIds[box.endpoint];
    if (!sid) return;
    window.open(boxWebBase(box.endpoint) + "/performers/" + sid, "_blank", "noopener,noreferrer");
  }

  // ─── Modal action buttons ────────────────────────────────────────────────
  // The scene modal's action row is React (src/features/modal/ui/actions.tsx).
  // The DOM ignore factory stays for the lazy discover bundle, which reaches
  // it through window.SDR.banButton; it now lives in src/ui/ban-button.ts.

  // ─── Scene rendering (grid / list) ───────────────────────────────────────

  // Native SceneCardGrid zoom formula:
  //   maxUsable = containerWidth - 30
  //   cols      = ceil(maxUsable / zoomWidths[zoom])
  //   cardWidth = maxUsable / cols - 10   (cards carry 5px margins → 10px gap)
  var ZOOM_WIDTHS = [280, 340, 480, 640];

  // Layout every rendered card grid (performer tab + discover page). Each
  // grid records its own zoom in data-zoom at render time, so one call —
  // including from the window resize handler — relayouts them all.
  function layoutCardGrid() {
    document.querySelectorAll(".sdr-card-grid").forEach(function (grid) {
      var cards = grid.querySelectorAll(".scene-card");
      // CSS grid 容器（发现页模块、窄屏演员弹窗）由网格轨道决定列宽：
      // 清掉可能残留的 inline width 后跳过（用户 2026-10-27）
      if (getComputedStyle(grid).display === "grid") {
        for (var k = 0; k < cards.length; k++) cards[k].style.width = "";
        return;
      }
      // 窄屏原生 Stash 卡片是单列全宽（实测 ≤576：容器宽 − 10px），旧公式
      // 多减了 30px。只对演员/工作室详情 tab 生效；发现页网格是 CSS grid
      // 已在上面跳过，演员弹窗 481–576 仍走公式（用户 2026-10-27）
      var narrowNative = window.innerWidth <= 576 &&
        !grid.closest(".sdr-dp-page") && !grid.closest(".sdr-dp-modal-scenes");
      var zoom = parseInt(grid.getAttribute("data-zoom"), 10);
      if (isNaN(zoom)) zoom = _state.zoom;
      var cardW;
      if (narrowNative) {
        cardW = Math.max(120, grid.clientWidth - 10);
      } else {
        var maxUsable = Math.max(120, grid.clientWidth - 30);
        var cols = Math.max(1, Math.ceil(maxUsable / ZOOM_WIDTHS[zoom]));
        cardW = maxUsable / cols - 10;
      }
      for (var i = 0; i < cards.length; i++) {
        cards[i].style.width = cardW + "px";
      }
    });
  }

  // ── List view — 1:1 native .table-list.scene-table (scene list table) ──
  // Structure captured from the native scenes page list mode; themes apply
  // automatically via native class names. No select-col (no bulk operations).
  function buildSceneTable(pageItems) {
    var wrap = document.createElement("div");
    wrap.className = "table-list scene-table sdr-scene-table";

    var table = document.createElement("table");
    table.className = "table table-striped table-bordered";

    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    [
      ["cover_image", tc("封面图片", "Cover")],
      ["title", tc("标题", "Title")],
      ["date", tc("日期", "Date")],
      ["scene_code", tc("工作室代码", "Studio Code")],
      ["duration", tc("时长", "Duration")],
      ["studio", tc("工作室", "Studio")],
      ["performers", tc("演员", "Performers")],
      ["tags", tc("标签", "Tags")],
    ].forEach(function (col) {
      var th = document.createElement("th");
      th.className = col[0] + "-head";
      th.textContent = col[1];
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    var borderRow = document.createElement("tr");
    var borderTh = document.createElement("th");
    borderTh.className = "border-row";
    borderTh.colSpan = 100;
    borderRow.appendChild(borderTh);
    thead.appendChild(borderRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    pageItems.forEach(function (item) {
      tbody.appendChild(buildSceneRow(item));
    });
    table.appendChild(tbody);

    wrap.appendChild(table);
    return wrap;
  }

  // Cover candidates are tried in order: an external hot-link can answer 403,
  // and the next candidate is tried.

  // 动图候选（外站 gif / webp）：直接塞进 src 时，网络失败要等浏览器
  // 超时才触发 onerror，期间封面是空的（先黑屏再恢复静态图）。
  // 方案 A+B（用户 2026-10-26）：静态图先行 + 首图后台探测；失败写入
  // sessionStorage 负缓存，切页重建卡片时不再重复等待。
  // A first image on another host gets the same treatment: it is not animated,
  // but it can fail all the same. "Risky" therefore means a different host as
  // well as an animation; next() also skips cached failures.
  // The negative cover cache lives in src/stores/image-fail.ts.

  function setCoverImage(img, images) {
    var list = (images || []).map(function (i) { return i && i.url; })
      .filter(function (u) { return typeof u === "string" && u; });

    // 需要「静态先行」的首图：动图，或与后备图不同域（外站直链）。
    // A first image on another host than the fallback is treated as risky:
    // it can fail to load and leave the cover blank for a moment. A box that
    // hosts its own images gives no such signal.
    var risky = riskyFirst(list) ? list[0] : "";
    var rest = list.slice(risky ? 1 : 0);
    // 10 分钟内确认失败 → 直接静态图；更早的失败仍先静态，但后台重探一次
    var riskTs = risky ? imgFailTs(risky) : 0;
    if (riskTs && Date.now() - riskTs < IMG_FAIL_RETRY) risky = "";

    var idx = 0, curSrc = "", fallbackSrc = "";
    // 负缓存整张读一次：每次重建卡片会进来一次，循环里再逐条解析就白花 JSON.parse
    var failMap = imgFailMap(), now = Date.now();
    function next() {
      // 10 分钟内确认失败的候选跳过（抖动期不反复重演空白）；更早的失败仍试一次。
      // 原来这里只看 12h TTL，一次网络波动就把封面钉死到会话结束 ——
      // 详情弹窗那边一直是 10 分钟窗口（probeModalGallery），两边语义现在对齐
      //（用户 2026-10-31：换节点后弹窗能显示、列表一直空）。
      while (idx < rest.length) {
        var ts = failMap[rest[idx]];
        if (ts && now - ts < IMG_FAIL_RETRY) { idx++; continue; }
        break;
      }
      if (idx >= rest.length) { img.style.visibility = "hidden"; return; }
      curSrc = rest[idx++];
      fallbackSrc = curSrc;
      img.style.visibility = "visible";
      img.src = curSrc;
    }
    img.onerror = function () {
      markImgFailed(curSrc);
      next();
    };
    next();

    if (!risky) return;
    // 超时（慢图）不算失败：保留静态图，不写负缓存（用户 2026-10-26）
    probeUrl(risky, 15000).then(function (st) {
      if (st === "error") { markImgFailed(risky); return; }
      if (st !== "ok") return;
      clearImgFail(risky); // 重探成功，解除负缓存
      img.onerror = function () {
        markImgFailed(risky);
        if (fallbackSrc) {
          img.onerror = function () { img.style.visibility = "hidden"; };
          img.src = fallbackSrc;
        } else {
          img.style.visibility = "hidden";
        }
      };
      img.style.visibility = "visible";
      img.src = risky;
    });
  }

  function buildSceneRow(item) {
    var sc = item.scene;
    var tr = document.createElement("tr");

    // Cover — click opens the same detail modal as grid cards
    var coverTd = document.createElement("td");
    coverTd.className = "cover_image-data";
    var coverLink = document.createElement("a");
    coverLink.href = "javascript:void(0)";
    coverLink.onclick = function () { openModal(item, tr); };
    if (item.images.length > 0) {
      var img = document.createElement("img");
      img.loading = "lazy";
      img.className = "image-thumbnail";
      img.alt = sc.title || sc.code || "";
      setCoverImage(img, item.images);
      coverLink.appendChild(img);
    }
    coverTd.appendChild(coverLink);
    tr.appendChild(coverTd);

    // Title — opens the stash-box scene page in a new tab (does NOT open the modal)
    var titleTd = document.createElement("td");
    titleTd.className = "title-data";
    var titleLink = document.createElement("a");
    titleLink.href = boxSceneUrl(item.endpoint, sc.id);
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.title = sc.title || sc.code || "";
    var titleSpan = document.createElement("span");
    titleSpan.className = "ellips-data";
    titleSpan.textContent = sc.title || sc.code || tc("无标题", "Untitled");
    titleLink.appendChild(titleSpan);
    titleTd.appendChild(titleLink);
    // 列表模式同款标记：行里没有封面角标的位置，文字尾巴上补一个（同上，只在
    // 「临时查看已忽略」时出现）
    if (_state.showIgnored && isItemIgnored(item)) {
      var ignTag = document.createElement("span");
      ignTag.className = "sdr-row-ignored";
      ignTag.textContent = tc("已忽略", "Ignored");
      titleTd.appendChild(ignTag);
    }
    tr.appendChild(titleTd);

    // Date / studio code / duration — plain cells
    var dateTd = document.createElement("td");
    dateTd.className = "date-data";
    dateTd.textContent = sc.release_date || "";
    tr.appendChild(dateTd);

    var codeTd = document.createElement("td");
    codeTd.className = "scene_code-data";
    codeTd.textContent = sc.code || "";
    tr.appendChild(codeTd);

    var durTd = document.createElement("td");
    durTd.className = "duration-data";
    durTd.textContent = sc.duration ? formatDuration(sc.duration) : "";
    tr.appendChild(durTd);

    // Studio — plain ellips-data (plugin rows have no filter-target pages)
    var studioTd = document.createElement("td");
    studioTd.className = "studio-data";
    if (sc.studio && sc.studio.name) {
      var studioSpan = document.createElement("span");
      studioSpan.className = "ellips-data";
      studioSpan.textContent = sc.studio.name;
      studioTd.appendChild(studioSpan);
    }
    tr.appendChild(studioTd);

    // Performers — native comma-list, plain <li><span> (no filter links)
    var perfTd = document.createElement("td");
    perfTd.className = "performers-data";
    var perfUl = document.createElement("ul");
    perfUl.className = "comma-list overflowable";
    (sc.performers || []).forEach(function (p) {
      var name = (p && p.performer && p.performer.name) || "";
      if (!name) return;
      var li = document.createElement("li");
      var span = document.createElement("span");
      span.textContent = name;
      li.appendChild(span);
      perfUl.appendChild(li);
    });
    perfTd.appendChild(perfUl);
    tr.appendChild(perfTd);

    // Tags — same comma-list structure
    var tagTd = document.createElement("td");
    tagTd.className = "tags-data";
    var tagUl = document.createElement("ul");
    tagUl.className = "comma-list overflowable";
    (sc.tags || []).forEach(function (t) {
      var name = (t && t.name) || "";
      if (!name) return;
      var li = document.createElement("li");
      var span = document.createElement("span");
      span.textContent = name;
      li.appendChild(span);
      tagUl.appendChild(li);
    });
    tagTd.appendChild(tagUl);
    tr.appendChild(tagTd);

    return tr;
  }

  // The card's two DOM-only parts, kept as reusable builders so the React card
  // can host them in slots instead of re-implementing image fallback and
  // hover popovers.
  function renderCardCover(container, item) {
    container.innerHTML = "";
    if (!item.images || !item.images.length) return;
    var sc = item.scene || {};
    var img = document.createElement("img");
    img.className = "scene-card-preview-image";
    img.loading = "lazy";
    img.alt = sc.title || sc.code || "";
    setCoverImage(img, item.images);
    container.appendChild(img);
  }

  function renderCardPopovers(container, item, st) {
    var sc = item.scene || {};
    var performers = (sc.performers || []).map(function (p) { return p.performer; }).filter(Boolean);
    var tags = (sc.tags || []).filter(Boolean);
    if (!(performers.length > 0 || tags.length > 0)) return;

    container.appendChild(document.createElement("hr"));
    var popovers = document.createElement("div");
    popovers.setAttribute("role", "group");
    popovers.className = "card-popovers btn-group";

    if (tags.length > 0) {
      var tagCount = document.createElement("div");
      tagCount.className = "tag-count";
      var tagBtn = document.createElement("button");
      tagBtn.type = "button";
      tagBtn.className = "minimal btn btn-primary";
      tagBtn.title = tc("标签", "Tags");
      tagBtn.innerHTML = SDR_ICON_TAG + "<span>" + tags.length + "</span>";
      attachHoverPopover(tagBtn, function () { return buildTagPopoverContent(tags); });
      tagCount.appendChild(tagBtn);
      popovers.appendChild(tagCount);
    }

    if (performers.length > 0) {
      var perfCount = document.createElement("div");
      perfCount.className = "performer-count";
      var perfBtn = document.createElement("button");
      perfBtn.type = "button";
      perfBtn.className = "minimal btn btn-primary";
      perfBtn.title = tc("演员", "Performers");
      perfBtn.innerHTML = SDR_ICON_USER + "<span>" + performers.length + "</span>";
      attachHoverPopover(perfBtn, function () {
        return buildPerformerPopoverContent(performers, item.endpoint, st.localPerformerMaps);
      });
      perfCount.appendChild(perfBtn);
      popovers.appendChild(perfCount);
    }

    container.appendChild(popovers);
  }

  // ctx (optional): view state override for the discover page —
  // { zoom, queryBoxes, localPerformerMaps }. Defaults to the performer tab's.
  function buildSceneCard(item, idx, ctx) {
    var st = ctx || _state;
    var sc = item.scene;

    // Native Stash grid-card structure (themes apply automatically):
    //   .scene-card.grid-card.card > .video-section (.scene-card-preview +
    //   .studio-overlay + .scene-specs-overlay) + .card-section (title/date/desc)
    var card = document.createElement("div");
    card.className = "scene-card zoom-" + st.zoom + " grid-card card sdr-scene-card";

    var videoSection = document.createElement("div");
    videoSection.className = "video-section thumbnail-section";

    var preview = document.createElement("div");
    preview.className = "scene-card-preview";

    renderCardCover(preview, item);

    // Box source pill — bottom-left corner (native has no fixed content there),
    // only meaningful with multiple stash-boxes.
    // 挂在 .thumbnail-section 而不是 .scene-card-preview：sfwswitch（社区「NSFW 模糊」
    // 插件）给 preview 整体上 blur(30px)，角标在这种子树里会跟着糊掉、字看不清
    // （用户 2026-10-28「库内徽章很不明显」的成因之一）。角标是文字信息，
    // 留在模糊层外更合理。
    if (st.queryBoxes.length > 1) {
      var boxBadge = document.createElement("span");
      boxBadge.className = "sdr-overlay-box";
      boxBadge.textContent = item.boxName;
      videoSection.appendChild(boxBadge);
    }

    // 「已忽略」角标：只在「临时查看已忽略」打开时出现。这些片平时被过滤器挡住，
    // 既然放出来了就得标明白 —— 否则用户以为忽略没生效（用户 2026-10-30）。
    // 插在「预告」之前：CSS 用相邻选择器把它后面的预告角标压下一行，两者不重叠。
    var shownIgnored = !!(st.showIgnored && isItemIgnored(item));
    if (shownIgnored) {
      var ignBadge = document.createElement("span");
      ignBadge.className = "sdr-overlay-ignored";
      ignBadge.textContent = tc("已忽略", "Ignored");
      videoSection.appendChild(ignBadge);
    }

    // Preview pill for future-dated scenes — top-left corner
    if (sc.release_date && sc.release_date > localDateStr(new Date())) {
      var prevBadge = document.createElement("span");
      prevBadge.className = "sdr-overlay-preview";
      prevBadge.textContent = tc("预告", "Preview");
      videoSection.appendChild(prevBadge);
    }

    videoSection.appendChild(preview);

    // Studio name — top-right (native .studio-overlay)
    if (sc.studio && sc.studio.name) {
      var studioEl = document.createElement("div");
      studioEl.className = "studio-overlay";
      var studioLink = document.createElement("a");
      studioLink.href = "javascript:void(0)";
      studioLink.textContent = sc.studio.name;
      studioEl.appendChild(studioLink);
      videoSection.appendChild(studioEl);
    }

    // Duration — bottom-right (native .scene-specs-overlay)
    if (sc.duration) {
      var specs = document.createElement("div");
      specs.className = "scene-specs-overlay";
      var dur = document.createElement("span");
      dur.className = "overlay-duration";
      dur.textContent = formatDuration(sc.duration);
      specs.appendChild(dur);
      videoSection.appendChild(specs);
    }

    card.appendChild(videoSection);

    // Below cover: title / date / intro (native .card-section layout)
    var cardSection = document.createElement("div");
    cardSection.className = "card-section";

    var title = document.createElement("h5");
    title.className = "card-section-title flex-aligned";
    var titleText = document.createElement("div");
    titleText.className = "TruncatedText";
    // 行数由插件 CSS 控制（默认 2 行，发现页窄屏 1 行）——inline style 无法被
    // 媒体查询覆盖，只能靠 !important，故迁到样式表（用户 2026-10-27）
    titleText.textContent = sc.title || sc.code || tc("无标题", "Untitled");
    title.appendChild(titleText);
    cardSection.appendChild(title);

    var details = document.createElement("div");
    details.className = "scene-card__details";

    if (sc.release_date) {
      var date = document.createElement("span");
      date.className = "scene-card__date";
      date.textContent = sc.release_date;
      details.appendChild(date);
    }

    if (sc.details) {
      var desc = document.createElement("div");
      desc.className = "TruncatedText scene-card__description";
      desc.textContent = sc.details;
      details.appendChild(desc);
    }

    cardSection.appendChild(details);

    // Native-style popover badges below the text: tag count + performer count
    renderCardPopovers(cardSection, item, st);

    card.appendChild(cardSection);

    card.onclick = function () { openModal(item, card); };
    return card;
  }

  // ─── Hover popovers on card badges (mimics native .hover-popover-content) ──

  var SDR_ICON_TAG =
    '<svg data-prefix="fas" data-icon="tag" class="svg-inline--fa fa-tag fa-icon" role="img" viewBox="0 0 512 512" aria-hidden="true">' +
    '<path fill="currentColor" d="M32.5 96l0 149.5c0 17 6.7 33.3 18.7 45.3l192 192c25 25 65.5 25 90.5 0L483.2 333.3c25-25 25-65.5 0-90.5l-192-192C279.2 38.7 263 32 246 32L96.5 32c-35.3 0-64 28.7-64 64zm112 16a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"></path></svg>';
  var SDR_ICON_USER =
    '<svg data-prefix="fas" data-icon="user" class="svg-inline--fa fa-user fa-icon" role="img" viewBox="0 0 448 512" aria-hidden="true">' +
    '<path fill="currentColor" d="M224 248a120 120 0 1 0 0-240 120 120 0 1 0 0 240zm-29.7 56C95.8 304 16 383.8 16 482.3 16 498.7 29.3 512 45.7 512l356.6 0c16.4 0 29.7-13.3 29.7-29.7 0-98.5-79.8-178.3-178.3-178.3l-59.4 0z"></path></svg>';


  // Show a hover-only popover under `el`; `buildContent()` returns a Node.
  // The popover is hoverable (mouse can rest on it without hiding) but fully
  // inert — clicks are swallowed so the scene modal never opens.
  function attachHoverPopover(el, buildContent) {
    var pop = null;
    var hideTimer = null;

    function show() {
      clearTimeout(hideTimer);
      if (pop && pop.parentNode) return;
      pop = document.createElement("div");
      pop.className = "popover hover-popover-content bs-popover-bottom show";
      pop.setAttribute("role", "tooltip");
      // Hoverable so the popover stays visible while the mouse is on it,
      // but no interaction is possible (display-only, never clickable)
      pop.style.pointerEvents = "auto";
      pop.style.cursor = "default";
      var arrow = document.createElement("div");
      arrow.className = "arrow";
      // Bootstrap's .arrow has no `left` and `margin: 0 .5rem` → it sits on
      // the left edge; center it on the popover's top edge instead
      arrow.style.left = "50%";
      arrow.style.margin = "0";
      arrow.style.transform = "translateX(-50%)";
      pop.appendChild(arrow);
      // Native hover popovers wrap content in .popover-body (padding, themed text)
      var body = document.createElement("div");
      body.className = "popover-body";
      body.appendChild(buildContent());
      pop.appendChild(body);
      document.body.appendChild(pop);

      var r = el.getBoundingClientRect();
      var pw = pop.offsetWidth;
      var left = r.left + r.width / 2 - pw / 2 + window.scrollX;
      left = Math.max(8, Math.min(left,
        window.scrollX + document.documentElement.clientWidth - pw - 8));
      pop.style.left = left + "px";
      pop.style.top = (r.bottom + window.scrollY + 6) + "px";

      // Keep the popover open while the mouse rests on it; the 150ms grace
      // period in hide() covers the badge → popover crossing
      pop.addEventListener("mouseenter", function () { clearTimeout(hideTimer); });
      pop.addEventListener("mouseleave", hide);
      pop.addEventListener("click", function (e) { e.stopPropagation(); });
    }

    function hide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
        pop = null;
      }, 150);
    }

    el.addEventListener("mouseenter", show);
    el.addEventListener("mouseleave", hide);
    // Badge clicks must not open the scene modal
    el.addEventListener("click", function (e) { e.stopPropagation(); });
  }

  function buildTagPopoverContent(tags) {
    var frag = document.createDocumentFragment();
    tags.forEach(function (t) {
      var span = document.createElement("span");
      span.className = "tag-item tag-link badge badge-secondary";
      span.textContent = t.name || "";
      frag.appendChild(span);
    });
    return frag;
  }

  function buildPerformerPopoverContent(performers, endpoint, localMaps) {
    var frag = document.createDocumentFragment();
    var localMap = (localMaps || {})[(endpoint || "").toLowerCase()] || {};

    var local = [];
    var remote = [];
    performers.forEach(function (p) {
      var lp = localMap[String(p.id).toLowerCase()];
      if (lp) local.push({ p: p, lp: lp });
      else remote.push(p);
    });

    function localRow(p, lp) {
      var row = document.createElement("div");
      row.className = "performer-tag-container row";
      var imgWrap = document.createElement("div");
      imgWrap.className = "performer-tag col m-auto zoom-2";
      var img = document.createElement("img");
      img.className = "image-thumbnail";
      img.alt = p.name || "";
      img.src = appUrl("/performer/" + lp.id + "/image");
      imgWrap.appendChild(img);
      row.appendChild(imgWrap);
      var name = document.createElement("span");
      name.className = "tag-item tag-link d-block badge badge-secondary";
      name.textContent = p.name || "";
      row.appendChild(name);
      return row;
    }

    function remoteRow(p) {
      var name = document.createElement("span");
      // No d-block: names flow side by side like the native tag popover badges
      name.className = "tag-item tag-link badge badge-secondary";
      name.textContent = p.name || "";
      return name;
    }

    // Local performers first (avatar + name), then non-local (name only)
    local.forEach(function (x) { frag.appendChild(localRow(x.p, x.lp)); });
    remote.forEach(function (p) { frag.appendChild(remoteRow(p)); });
    return frag;
  }


  // ─── Modal ────────────────────────────────────────────────────────────────

  var _modalBackId = 0;   // 返回键垫层 id（modalBack.hold 的返回值）
  var _modalGalleryDone = false;
  var _gallerySeq = 0;          // 当前弹窗的打开序号，DMM 探测回调凭它判断是否过期
  // 剧照按钮状态（用户 2026-11-01）：自动路径只探 r18 的 json，逐张枚举改成用户
  // 主动点按钮才跑。cid 为空表示这条解析不出版号（欧美片等），按钮永不出现。
  var _modalListProbed = null;  // Promise<list 中实际可加载的 URL>
  var _modalKeep = [];          // 探测通过的列表图（动图优先）
  var _modalExtra = [];         // 详情图 + DMM 截图

  // 翻页的目标序列：不从调用方传列表，而是从触发卡片反查同一容器里的兄弟节点 ——
  // .sdr-scene-card 与 .sdr-scene-table 的 tr 都挂了 __sdrItem，所以演员页 / 工作室页 /
  // 发现页 / 演员弹层四个入口自动都支持，不用各改一遍。演员卡（__kind:"performer"）
  // 没有 .scene，按 scene 是否存在过滤掉。
  var _modalNav = { list: [], idx: -1 };
  // 打开序号：连翻时用它丢弃过期回调（详情请求与图片探测都可能晚到）
  var _modalSeq = 0;

  function collectModalNav(anchor) {
    _modalNav = { list: [], idx: -1 };
    var host = null;
    if (anchor && anchor.closest) {
      host = anchor.closest(".sdr-card-grid") || anchor.closest(".sdr-scene-table") || anchor.closest("tbody");
    }
    if (!host) return;
    var nodes = host.querySelectorAll(".sdr-scene-card, tr");
    var list = [], idx = -1;
    for (var i = 0; i < nodes.length; i++) {
      var it = nodes[i].__sdrItem;
      if (!it || !it.scene) continue;
      if (nodes[i] === anchor || (nodes[i].contains && nodes[i].contains(anchor))) idx = list.length;
      list.push({ item: it, el: nodes[i] });
    }
    _modalNav = { list: list, idx: idx };
  }

  function modalNavStep(delta) {
    var nav = _modalNav;
    if (!nav.list.length || nav.idx < 0) return false;
    var target = nav.idx + delta;
    // 第一版到头就停：跨页/跨分组要接分页与筛选状态，牵扯面太大（用户 2026-11-01）
    if (target < 0 || target >= nav.list.length) return false;
    var entry = nav.list[target];
    openModal(entry.item, entry.el);
    // 翻过去的也算看过。点卡片那条路径的标已读挂在 click 上，这里走事件，
    // 发现页自己接（主 JS 不认识 readMark，也不能反向依赖 discover.js）
    try {
      document.dispatchEvent(new CustomEvent(SCENE_VIEWED_EVENT, {
        detail: { item: entry.item, el: entry.el }, bubbles: true,
      }));
    } catch (e) {}
    return true;
  }

  function openModal(item, anchor) {
    var seq = ++_modalSeq;
    _state.modal = item;
    _state.modalDetail = null;
    closePerformerCard();
    collectModalNav(anchor);
    var list = (item.images || []).map(function (i) { return i && i.url; })
      .filter(function (u) { return typeof u === "string" && u; });
    _modalGalleryDone = false;
    _gallerySeq = seq;
    _modalKeep = [];
    _modalExtra = [];
    // 外站直链可能被防盗链拒绝或只是很慢：弹层先显示静态后备图，
    // 再逐张后台探测、加载成功才补进轮播（用户 2026-10-26：打开不能先空白）
    var initial = list[0] || "";
    if (riskyFirst(list)) initial = list[1];
    resetCarousel(initial ? [initial] : []);
    _modalKeep = carouselState.images.slice();
    mountSceneModal();
    openSceneModal({
      index: _modalNav.idx,
      count: _modalNav.list.length,
    });
    // Back button closes the modal. Navigating reuses the same history entry,
    // otherwise every step would push one and back would walk a stack.
    if (_modalBackId) {
      if (!modalBack.rebind(_modalBackId, closeModal)) {
        _modalBackId = modalBack.hold(closeModal);
      }
    } else {
      _modalBackId = modalBack.hold(closeModal);
    }

    var addKeep = function (u) {
      if (seq !== _modalSeq) return;
      if (_modalKeep.indexOf(u) >= 0) return;
      _modalKeep = list.filter(function (x) { return x === u || _modalKeep.indexOf(x) >= 0; });
      recomputeModalImages();
    };
    var probes = list.map(function (u) {
      if (u === initial) return Promise.resolve();
      // 10 分钟内确认失败的直接跳过；更早的失败仍重探（可能只是当时抖动）
      var ts = imgFailTs(u);
      if (ts && Date.now() - ts < IMG_FAIL_RETRY) return Promise.resolve();
      return probeUrl(u, 15000).then(function (st) {
        if (st === "ok") {
          clearImgFail(u);
          if (seq === _modalSeq) addKeep(u);
        } else if (st === "error") {
          markImgFailed(u);
        }
        // timeout：只是慢，不写负缓存，下次打开再试
      });
    });
    // 4 秒后放行详情图合并（慢图探测继续在后台跑，成功后再补进轮播）
    _modalListProbed = Promise.race([
      Promise.all(probes),
      new Promise(function (r) { setTimeout(r, 4000); }),
    ]);

    // Fetch full detail in background
    fetchBoxSceneDetail(item.box, item.scene.id).then(function (detail) {
      // 连翻时旧场景的详情会晚到：不拦的话它会画到现在这条的弹窗上
      if (seq !== _modalSeq) return;
      if (detail) {
        _state.modalDetail = detail;
        updateModalDetail(detail);
        // Then probe DMM for screenshots (box images only carry the cover)
        probeModalGallery(detail, item);
      } else {
      }
    }).catch(function (e) {
      if (seq !== _modalSeq) return;
      console.warn("[SDR] scene detail fetch failed:", e);
    });
  }

  function closeModal() {
    closePerformerCard();
    unmountModalDetails();
    unmountCarousel();
    closeSceneModal();
    // Pop the history entry we pushed (the back-key path skips this).
    if (_modalBackId) { modalBack.release(_modalBackId); _modalBackId = 0; }
    _state.modal = null;
    _state.modalDetail = null;
    _modalNav = { list: [], idx: -1 };
  }

  function buildModalBody(body, item) {
    unmountModalDetails();
    unmountCarousel();
    unmountSceneActions();
    unmountSearchPanel();
    body.replaceChildren();
    var nav = _modalNav;

    // Section 1: Carousel (cover + screenshots)
    var carouselSection = document.createElement("div");
    carouselSection.className = "sdr-modal-section";
    carouselSection.style.padding = "0";
    var carouselHost = document.createElement("div");
    carouselSection.appendChild(carouselHost);
    mountCarousel(carouselHost);
    body.appendChild(carouselSection);

    // Section 2: Action buttons (React; open on the source / search / ignore)
    var actionSection = document.createElement("div");
    actionSection.className = "sdr-modal-section";
    var actionHost = document.createElement("div");
    actionSection.appendChild(actionHost);
    mountSceneActions(actionHost, {
      label: brandNameForEndpoint(item.endpoint),
    });
    body.appendChild(actionSection);

    // Section 3: Details (React; republished when the detail arrives)
    var details = document.createElement("div");
    details.className = "sdr-modal-section";
    body.appendChild(details);
    setModalDetails(item, item.scene);
    mountModalDetails(details);

    // URL 下方的一行提示（用户 2026-11-01）：桌面讲按键、移动端讲手势。两段都渲染，
    // 用媒体查询切换 —— 比读 UA 稳，也省得在 resize 时重算。
    // 末尾挂「当前位置 / 总数」：手机端箭头是隐藏的，这是那边唯一的位置参照；
    // 数字单独一个 span 用等宽数字，翻条时不会左右抖。翻条会整块重建弹窗，
    // 所以这里取 _modalNav 的当前值就够，不用额外刷新。
    if (nav.idx >= 0 && nav.list.length > 1) {
      var navHint = document.createElement("div");
      navHint.className = "sdr-modal-navhint";
      var hintKey = document.createElement("span");
      hintKey.className = "sdr-navhint-desktop";
      hintKey.textContent = tc("按 ← → 切换", "Press ← → to switch");
      var hintSwipe = document.createElement("span");
      hintSwipe.className = "sdr-navhint-mobile";
      hintSwipe.textContent = tc("左右滑动切换", "Swipe to switch");
      var hintPos = document.createElement("span");
      hintPos.className = "sdr-navhint-pos";
      hintPos.textContent = (nav.idx + 1) + " / " + nav.list.length;
      navHint.appendChild(hintKey);
      navHint.appendChild(hintSwipe);
      navHint.appendChild(hintPos);
      body.appendChild(navHint);
    }

    // Section 4: Search (React; the bar appears with the first request)
    openModalSearch(item, item.scene || {});
    var searchSection = document.createElement("div");
    searchSection.className = "sdr-modal-section";
    searchSection.setAttribute("data-sdr-search", "");
    var searchHost = document.createElement("div");
    searchSection.appendChild(searchHost);
    mountSearchPanel(searchHost);
    body.appendChild(searchSection);
  }

  // 探测图片可加载性：resolve "ok" | "error" | "timeout"。
  // 超时不等于失败——外站动图/大图可能只是慢（用户 2026-10-26）；
  // 只有 onerror 才是真失败，才写入负缓存。
  // 列表图（动图优先）+ 详情图 + DMM 截图，统一去重排序后重挂轮播
  function recomputeModalImages() {
    if (!_state.modal) return;
    var merged = dedupeUrls(_modalKeep.concat(_modalExtra));
    if (!merged.length) return;
    if (merged.join("|") === carouselState.images.join("|")) return;
    setCarouselImages(merged);
    placeSceneModalNav();
  }

  function probeModalGallery(detail, item) {
    if (_modalGalleryDone) return;
    _modalGalleryDone = true;
    // DMM 探测是异步的，翻到别的场景后它的回调还会回来（往 _modalExtra 里塞
    // 上一条的截图 → 新轮播里混进别的片）。用打开序号把它拦在门外。
    var mySeq = _gallerySeq;

    // 已确认加载失败的外站图不进轮播，避免左右切换时出现空白（用户 2026-10-26）
    var boxUrls = (detail.images || []).map(function (i) { return i.url; })
      .filter(function (u) { return u && !imgFailed(u); });
    _modalExtra = dedupeUrls(_modalExtra.concat(boxUrls));

    var sc = detail.scene || {};
    var contentId = null;
    (sc.urls || []).forEach(function (u) {
      if (!contentId && u.url) contentId = contentIdFromR18Url(u.url);
    });
    // 没有 R18 链接也照样能挖：番号 ABC-123 能推成 abc00123。所以「能不能挖」
    // 的判据是能否解析出 contentId，不是这条有没有挂 R18 链接（用户 2026-11-01）
    if (!contentId) contentId = deriveContentId(sc.code);

    var flush = function () {
      if (mySeq !== _gallerySeq) return;
      (_modalListProbed || Promise.resolve()).then(function () {
        if (mySeq !== _gallerySeq) return;
        recomputeModalImages();
      });
    };

    if (!contentId) { flush(); return; } // non-DMM scene: covers are all we have

    // 之前点过按钮（枚举跑完了，哪怕是 0 张）→ 直接回放，一个请求都不发
    var c = dmmCacheEntry(contentId);
    if (c.enumDone) {
      carouselState.gallery.cid = contentId;
      carouselState.gallery.tried = true;
      carouselState.gallery.found = (c.enumUrls || []).length;
      _modalExtra = dedupeUrls(_modalExtra.concat(c.enumUrls || []));
      publishCarousel();
      flush();
      return;
    }

    carouselState.gallery.cid = contentId;
    publishCarousel();
    // 自动路径只走 json（一次请求拿全部 URL，图片仍按需加载）。拿不到就把决定权
    // 交给用户 —— 逐张枚举会真的把图下下来，翻条时不该默认跑
    dmmJsonUrls(contentId).then(function (galleryUrls) {
      if (mySeq !== _gallerySeq) return;
      if (galleryUrls && galleryUrls.length) {
        carouselState.gallery.tried = true;
        _modalExtra = dedupeUrls(_modalExtra.concat(galleryUrls));
        flush();
      } else {
        // 角标换成「查找剧照」；轮播本身不动，所以单独刷一次角标
        publishCarousel();
      }
    }).catch(function (e) {
      if (mySeq !== _gallerySeq) return;
      console.warn("[SDR] DMM gallery probe failed:", e);
      publishCarousel();
    });
  }


  function firstShotIndex() {
    for (var i = 0; i < carouselState.images.length; i++) {
      if (String(carouselState.images[i]).indexOf("awsimgsrc.dmm.com") >= 0) return i;
    }
    return -1;
  }

  /** The explicit DMM probe, started from the carousel's badge button. */
  function startGalleryProbe() {
    var g = carouselState.gallery;
    if (!g.cid || g.loading || g.tried) return;
    g.loading = true;
    g.found = 0;
    publishCarousel();
    var mySeq = _gallerySeq;

    var onImage = function (url) {
      if (mySeq !== _gallerySeq) return;
      g.found++;
      _modalExtra = dedupeUrls(_modalExtra.concat([url]));
      if (!g.jumpTo) g.jumpTo = url;
      publishCarousel();
      (_modalListProbed || Promise.resolve()).then(function () {
        if (mySeq !== _gallerySeq) return;
        recomputeModalImages();
        // Jump to the first shot as soon as it lands, not after all 30.
        if (g.jumpTo && !g.jumped) {
          var i = carouselState.images.indexOf(g.jumpTo);
          if (i >= 0) { g.jumped = true; carouselState.index = i; publishCarousel(); }
        }
      });
    };

    dmmEnumerated(g.cid, onImage).then(function (all) {
      if (mySeq !== _gallerySeq) return;
      g.loading = false;
      g.tried = true;
      g.found = (all || []).length;
      if (!g.found) {
        g.empty = true;
        publishCarousel();
        setTimeout(function () {
          if (mySeq !== _gallerySeq || carouselState.gallery !== g) return;
          g.empty = false;
          publishCarousel();
        }, 2500);
        return;
      }
      _modalExtra = dedupeUrls(_modalExtra.concat(all || []));
      (_modalListProbed || Promise.resolve()).then(function () {
        if (mySeq !== _gallerySeq) return;
        recomputeModalImages();
        // The cache hit path never called onImage, so jump here too.
        if (!g.jumped) {
          var i = firstShotIndex();
          if (i >= 0) { g.jumped = true; carouselState.index = i; publishCarousel(); }
        }
        publishCarousel();
      });
    }).catch(function (e) {
      console.warn("[SDR] gallery enumeration failed:", e);
      if (mySeq !== _gallerySeq) return;
      g.loading = false;
      g.tried = true;
      g.empty = true;
      publishCarousel();
      setTimeout(function () {
        if (mySeq !== _gallerySeq || carouselState.gallery !== g) return;
        g.empty = false;
        publishCarousel();
      }, 2500);
    });
  }

  function updateModalDetail(detail) {
    if (!_state.modal) return;
    setModalDetails(_state.modal, detail.scene);
    // A search started before the detail arrived can now use its performers.
    updateModalSearchScene(detail.scene || {});
    // Carousel (cover + DMM screenshots) is handled by probeModalGallery().
  }

  // ─── Floating performer avatar card ──────────────────────────────────────
  // The card is React (src/features/modal/ui/performer-card.tsx). What stays
  // here is the box-dependent half: the avatar URL and the profile lookup run
  // through the shared box throttle.

  function showPerformerCard(pill, item, performer) {
    if (!pill.isConnected) return;
    mountPerformerCard();
    openPerformerCard({
      pill: pill,
      url: boxWebBase(item.endpoint) + "/performers/" + performer.id,
      image: (((performer.images || [])[0] || {}).url) || "",
      performerId: String(performer.id),
    });
  }

  // ─── Action: ignore one scene (§C8 / §5.2) ───────────────────────────────

  function toggleIgnoreScene(item) {
    if (!SDR.dpIgnore) return;   // 进退业务逻辑：二次确认交给 sdrBanButton
    // 已在忽略列表里（「临时查看已忽略」下点开卡片才会走到）：重复忽略是幂等的，
    // 但撤销会把更早那次决策一起删掉，所以这里直接不动作（用户 2026-10-30）
    if (isItemIgnored(item)) {
      closeModal();
      SDR.toast(tc("已在忽略列表里", "Already in the ignore list"), { duration: 4000 });
      return;
    }
    var r = SDR.dpIgnore.ignoreScene(item);
    var sc = item.scene || {};
    var name = sc.title || sc.code || String(sc.id);
    if (!r.ok) {
      // 写失败必须说出来（§3.2）：不能让 UI 显示"已忽略"而实际没落库
      showModalNotice(tc("忽略失败：浏览器存储写不进去（可能已满）",
                         "Ignore failed: browser storage rejected the write"), "error");
      SDR.toast(tc("忽略失败：记录只保留在本次会话", "Ignore failed: kept in memory only"),
        { duration: 6000 });
      return;
    }

    closeModal();
    if (item._dp) {
      // 发现页：卡片由页面重绘（filterPipeline 会再跑一遍）
      try { window.dispatchEvent(new CustomEvent("sdr:ignore-changed")); } catch (_) {}
    } else {
      // 演员页发现 tab：卡片留着，靠 getFilteredMissing 的过滤器隐藏 —— 这样
      // 「临时查看已忽略」还能把它拿回来（用户 2026-10-30）
      renderTabContent();
    }

    var msg = tc("已忽略「" + name + "」", "Ignored: " + name);
    if (r.dropped) {
      msg += tc(" · 超出上限，淘汰最旧 " + r.dropped + " 条",
                " · cap reached, dropped " + r.dropped + " oldest");
    }
    SDR.toast(msg, {
      actionText: tc("撤销", "Undo"),
      onAction: function () {
        SDR.dpIgnore.remove("scenes", r.key);
        try { window.dispatchEvent(new CustomEvent("sdr:ignore-changed")); } catch (_) {}
        if (!item._dp) renderTabContent();
      },
    });
  }

  // ─── Box performer detail (the avatar card) ─────────────────────────────
  // Fetched once and cached: the floating card needs the full profile, and a
  // second request for the same performer is pure waste.

  var BOX_PERF_DETAIL_QUERY =
    "query($id:ID!){findPerformer(id:$id){id name disambiguation aliases deleted " +
    "gender country birth_date death_date urls{url} images{url} height cup_size band_size " +
    "waist_size hip_size career_start_year career_end_year ethnicity hair_color eye_color " +
    "tattoos{location description} piercings{location description}}}";

  // 详情只拉一次、两处共用（用户 2026-10-30）：演员弹层以前拉子集（性别/年龄/
  // 别名/国籍/头像 ≈2.2KB），点「加入库」再拉全字段（≈4.3KB）——重复了一整份
  // name/aliases/images/gender/country/birth_date，且第二次要等一个往返。
  // 改成一律走全字段 + 内存缓存：入库预览变成零请求即时出，重开同一个演员也不再拉。
  // TTL 10 分钟——源上的档案不会在这段时间里改到你正在看的那一笔上。
  var BOX_PERF_DETAIL_TTL_MS = 10 * 60 * 1000;
  var BOX_PERF_DETAIL_MAX = 64;              // 条目上限，防反复浏览把内存撑起来
  var _boxPerfDetail = Object.create(null);  // "endpoint|stashId" → {at, p}
  var _boxPerfInflight = Object.create(null);

  function boxPerfCacheTrim() {
    var keys = Object.keys(_boxPerfDetail);
    if (keys.length <= BOX_PERF_DETAIL_MAX) return;
    keys.sort(function (a, b) { return (_boxPerfDetail[a].at || 0) - (_boxPerfDetail[b].at || 0); });
    keys.slice(0, keys.length - BOX_PERF_DETAIL_MAX).forEach(function (k) { delete _boxPerfDetail[k]; });
  }

  // 失败一律降级为 null（不写缓存）：调用方原本就有各自的兜底——弹层不显示这几行
  // 标签，入库弹窗退成「只有名字 + 源编号」的最小档案。
  function boxPerfDetail(endpoint, apiKey, stashId, timeoutMs) {
    var key = String(endpoint || "") + "|" + String(stashId || "");
    var hit = _boxPerfDetail[key];
    if (hit && Date.now() - hit.at < BOX_PERF_DETAIL_TTL_MS) return Promise.resolve(hit.p);
    if (_boxPerfInflight[key]) return _boxPerfInflight[key];
    var id = key.slice(key.indexOf("|") + 1);
    var p = callBoxGQL(endpoint, apiKey, BOX_PERF_DETAIL_QUERY, { id: id }, timeoutMs || 12000)
      .then(function (r) {
        var pf = (r && r.findPerformer) || null;
        if (pf) { _boxPerfDetail[key] = { at: Date.now(), p: pf }; boxPerfCacheTrim(); }
        return pf;
      })
      .catch(function (e) {
        console.warn("[SDR] performer detail failed:", (e && e.message) || e);
        return null;
      });
    // 并发的第二次调用共用同一条在途请求（弹层刚开就点「加入库」时很常见）。
    // p 已在上面 catch 过，永远不会拒绝 → 派生出来的这条也不会，无需再兜。
    _boxPerfInflight[key] = p.then(function (pf) {
      delete _boxPerfInflight[key];
      return pf;
    });
    return _boxPerfInflight[key];
  }

  // ─── Action: Open in box ─────────────────────────────────────────────────

  function handleOpenInBox(item) {
    var url = boxSceneUrl(item.endpoint, item.scene.id);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  // ─── Search notices ──────────────────────────────────────────────────────
  // The search panel, the action row and the ignore flow are React modules now
  // (src/features/modal/search-*). What remains here is the one notice helper
  // the rest of this file still calls.

  function showModalNotice(text, type) {
    pushSearchNotice(text, type === "error" ? "error" : "info");
  }

  // ─── Observers / init ─────────────────────────────────────────────────────

  var _observerTimer = null;

  function setupObservers() {
    var target = document.querySelector(".main-content") || document.querySelector("#root") || document.body;
    var observer = new MutationObserver(function () {
      if (!isPerformerPath(window.location) && !isStudioPath(window.location)) { resetTabInjection(); return; }
      clearTimeout(_observerTimer);
      _observerTimer = setTimeout(ensureTabInjected, 200);
    });
    observer.observe(target, { childList: true, subtree: true });

    var origPush = history.pushState;
    var origReplace = history.replaceState;
    history.pushState = function () { origPush.apply(this, arguments); onUrlChange(); };
    history.replaceState = function () { origReplace.apply(this, arguments); onUrlChange(); };
    window.addEventListener("popstate", onUrlChange);
  }

  // Drop everything tied to the previous performer (including the edit-panel poll
  // and the one-off "unlimited time" flag), so a new performer starts clean.
  function resetPerformerState() {
    _state.performerId = null;
    _state.entityType = "performer";
    _state.cachedMissing = [];
    _state.loadError = "";
    _state.viewState = "";
    _state.loadInitiated = false;
    _state.queryBoxes = [];
    _state.searchQuery = "";
  }

  function onUrlChange() {
    if (!isPerformerPath(window.location) && !isStudioPath(window.location)) {
      resetTabInjection();
      resetPerformerState();
      return;
    }
    var pid = isStudioPath(window.location) ? studioIdFrom(window.location) : performerIdFrom(window.location);
    if (pid && pid !== _state.performerId) {
      resetPerformerState();
      _state.performerId = pid;
      resetTabInjection();
    }
    setTimeout(ensureTabInjected, 300);
    setTimeout(ensureTabInjected, 800);
  }

  // ─── Shared API for the discover-page module ─────────────────────────────
  // discover.js (the "发现" nav page) is a SEPARATE file loaded on demand via
  // the enableDiscoverPage setting — see maybeLoadDiscover below. Everything
  // it needs from this closure is exported here once; when the switch is off
  // the module never loads and this object is simply never read.
  // ─── Ignore records ─────────────────────────────────────────────────────
  // Moved to src/stores/ignore.ts.

  // ─── Import field defaults ──────────────────────────────────────────────
  // Moved to src/stores/import-prefs.ts.

  // ─── Clipboard ────────────────────────────────────────────────────────
  // Moved to src/lib/dom.ts.

  // ─── 轻量 toast（§5.2 撤销）─────────────────────────────────────────────
  // 只有一处用途也要有：忽略是"一按就消失"的操作，没有撤销入口等于误触即丢。
  var _toastEl = null, _toastTimer = 0;
  function dpToast(text, opts) {
    opts = opts || {};
    try {
      if (_toastEl) { _toastEl.remove(); _toastEl = null; }
      clearTimeout(_toastTimer);
      var t = document.createElement("div");
      t.className = "sdr-toast";
      var span = document.createElement("span");
      span.className = "sdr-toast-text";
      // 汇总类提示只需要三个符号，用 innerHTML 才能上色；其余一律 textContent
      // （用户输入 / 源站标题都可能带尖括号，不拼进 HTML）
      if (opts.html) span.innerHTML = opts.html;
      else span.textContent = text;
      t.appendChild(span);
      function close() {
        clearTimeout(_toastTimer);
        if (_toastEl === t) _toastEl = null;
        if (t.isConnected) t.remove();
      }
      if (opts.title) span.title = opts.title;
      if (opts.actionText && typeof opts.onAction === "function") {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "sdr-toast-act";
        b.textContent = opts.actionText;
        b.onclick = function () { close(); opts.onAction(); };
        t.appendChild(b);
      }
      document.body.appendChild(t);
      _toastEl = t;
      requestAnimationFrame(function () { if (t.isConnected) t.classList.add("show"); });
      _toastTimer = setTimeout(close, opts.duration || 4000);
      return close;
    } catch (_) { return function () {}; }
  }

  // ─── 返回键先关弹窗（论坛 p0rnb0x 2026-10-29 反馈）───────────────────────
  // 手机上按系统返回键时，Stash 的路由会把整个插件页退掉 —— 弹窗还开在上面就
  // 直接跳回进入插件页之前的页面，用户得重新找一遍入口。这里加一层垫片：
  //   打开弹窗 → 压一条**同 URL** 的 history 记录；
  //   返回键 → 退掉的是我们这条（pathname 没变，路由其实没动），在 popstate 里
  //            关掉最上层弹窗，页面留在原地；
  //   自己按 × 关 → 把这条记录 back 掉，否则用户以后要多按一次返回键才走得掉。
  // 只在能 pushState 成功时才登记（压不进去就退化成「只能用 × 关」，
  // 绝不劫持返回键）。
  var _backLayers = [];
  var _backSeq = 0;
  var _backEcho = 0;   // 我们自己发起 history.back() 时预期收到几次 popstate

  var modalBack = {
    hold: function (closeFn) {
      var layer = { id: ++_backSeq, close: closeFn, byBack: false };
      try {
        history.pushState({ sdrBack: layer.id }, "", location.href);
      } catch (e) {
        return 0;
      }
      _backLayers.push(layer);
      return layer.id;
    },
    // 弹窗在原地重建（如入库字段弹窗「全选」）时复用同一条垫层，但 close 是新的
    // 闭包 —— 不换掉的话返回键会去调已经拆掉的旧 overlay，表现成「垫层被吃掉、
    // 弹窗还开着」。rebind 只换回调，不动 history，所以不会多压一条记录。
    rebind: function (id, closeFn) {
      if (!id) return false;
      for (var k = _backLayers.length - 1; k >= 0; k--) {
        if (_backLayers[k].id === id) { _backLayers[k].close = closeFn; return true; }
      }
      return false;
    },
    release: function (id) {
      if (!id) return;
      var i = -1;
      for (var k = _backLayers.length - 1; k >= 0; k--) {
        if (_backLayers[k].id === id) { i = k; break; }
      }
      if (i === -1) return;
      var layer = _backLayers[i];
      _backLayers.splice(i, 1);
      if (layer.byBack) return;      // 这条已经被返回键退掉了
      _backEcho++;
      try { history.back(); } catch (e) { _backEcho--; }
    },
  };

  window.addEventListener("popstate", function () {
    if (_backEcho > 0) { _backEcho--; return; }
    if (!_backLayers.length) return;   // 不是我们压的条目 → 正常退页
    var layer = _backLayers[_backLayers.length - 1];
    layer.byBack = true;
    try { if (layer.close) layer.close(); } catch (e) { console.error("[SDR] close on back:", e); }
    var idx = _backLayers.indexOf(layer);
    if (idx !== -1) _backLayers.splice(idx, 1);   // close 没走 release 时的兜底
  });

  window.SDR = {
    version: PLUGIN_VERSION,
    // GraphQL
    callGQL: callGQL,
    // internal URL builder (respects sub-path deployments — see appUrl)
    appUrl: appUrl,
    callBoxGQL: callBoxGQL,
    // box 演员详情：弹层与入库共用一次请求（见 BOX_PERF_DETAIL_QUERY 处注释）
    boxPerfDetail: boxPerfDetail,
    // 两处「忽略」按钮共用的外观（场景详情弹窗 / 演员详情弹层）
    banButton: sdrBanButton,
    callBoxSceneList: callBoxSceneList,
    callBoxPerformerList: callBoxPerformerList,
    boxRateLimiter: _boxRateLimiter,
    // config
    getStashBoxes: getStashBoxes,
    getPluginSettings: getPluginSettings,
    // i18n / dates
    tc: tc,
    t: t,
    isZh: isZh,
    localDateStr: localDateStr,
    recentCutoffDate: recentCutoffDate,
    previewCutoffDate: previewCutoffDate,
    // boxes
    brandNameForEndpoint: brandNameForEndpoint,
    boxSceneUrl: boxSceneUrl,
    boxWebBase: boxWebBase,
    BOX_SCENE_FIELDS: BOX_SCENE_FIELDS,
    BOX_TIMEOUT_MS: BOX_TIMEOUT_MS,
    boxErrText: boxErrText,
    // rendering (buildSceneCard/isSceneOwned accept a ctx/keys override)
    buildSceneCard: buildSceneCard,
    buildSceneTable: buildSceneTable,
    layoutCardGrid: layoutCardGrid,
    openModal: openModal,
    // The lazy discover bundle reaches the server store through this object;
    // it is a separate script and cannot import these modules.
    store: storeBridge,
    // Manual entry point for the catalog pass; the UI trigger lands with
    // Phase 3.
    catalogSync: runCatalogSync,
    // UI atoms
    // events
    SCENE_SAVED_EVENT: SCENE_SAVED_EVENT,
    // 剪贴板：局域网 http 访问时 navigator.clipboard 是 undefined，统一走这里
    copyText: copyText,
    // 图片失败负缓存（发现页刷新按钮清空：换节点 / 网络恢复后封面要能回来）
    clearAllImgFail: clearAllImgFail,
    // ignore records (§3) + undo toast
    dpIgnore: dpIgnore,
    toast: dpToast,
    // 批量入库结束的汇总（三个符号 + 数字），发现页与演员页 tab 共用
    // 入库字段开关（§C6）默认值 + 演员入库弹窗（discover.js 的演员弹层用）
    // 演员批量入库（多选「入库」时用，不弹预览 —— 用户 2026-10-29）
    // 场景入库弹窗的提交半边（批次7 批量入库复用，不吃弹窗）
    // 贴顶环境（顶栏高度 / 页面底色）：发现页挂载时再量一次，防止插件脚本
    // 早于 Stash 顶栏就绪时量到 0
    syncStickyEnv: syncStickyEnv,
    // The search ranking is a module now (features/modal/search-rank.ts); the
    // render half is React and has no DOM entry point to export.
    // follow polling (force = bypass the 6h throttle; used after favorites import)
    pollFollowed: pollFollowed,
    // 返回键先关弹窗（discover.js 的四个弹窗复用同一套垫片）
    modalBack: modalBack,
    // 弹层滚到边界别把背后页面带走（场景详情弹窗与 discover.js 的弹层共用）
    guardScrollChain: guardScrollChain,
    // 点遮罩关闭 + 防误触（七个弹层共用）
    bindOverlayClose: bindOverlayClose,
  };

  // ─── Discover nav entry + route shell (synchronous top-level registration) ─
  // The nav button and the /plugins/stashDiscover-ravend route MUST be registered in
  // the same wave as every other plugin's patches (synchronously at plugin-
  // script load, before React's first render — the pattern LockdownI18n and
  // stash-curator use). discover.js loads one settings-fetch later and would
  // lose that race intermittently, so the MAIN JS owns the registration and a
  // lightweight React shell; discover.js only supplies the page component via
  // window.SDR.discoverMount + the "sdr:discover-ready" event.
  // The enableDiscoverPage yml setting is cached in localStorage so this
  // synchronous decision matches the last known state; maybeLoadDiscover's
  // async fetch refreshes the cache and corrects within one load.
  var DISCOVER_CACHE_KEY = "SDR:discoverOn";

  function discoverCachedOn() {
    try { return localStorage.getItem(DISCOVER_CACHE_KEY) !== "0"; } catch (_) { return true; }
  }

  // ─── Follow polling ──────────────────────────────────────────────────────
  // Moved to src/stores/follow-poll.ts.
  function pollFollowed(force) {
    return dpPollFollowed(force || false);
  }

  (function registerDiscoverEntry() {
    if (!discoverCachedOn()) return;
    var Api = window.PluginApi;
    if (!Api || !Api.register || typeof Api.register.route !== "function" || !Api.React) return;
    var React = Api.React;
    var Nav = Api.libraries.Bootstrap.Nav;
    var NavLink = Api.libraries.ReactRouterDOM.NavLink;
    var FontAwesomeIcon = Api.libraries.ReactFontAwesome.FontAwesomeIcon;
    var FAS = Api.libraries.FontAwesomeSolid || {};

    // ── 原生「菜单项目」开关（用户 2026-10-30，照 binge 的做法）──────────────
    // Stash 的 MainNavbar 只渲染 interface.menuItems 里列出的**内置**项，插件项
    // 永远不会被它自己渲染。要做到「和内置项一样能被勾选」，必须两件事：
    //   1) patch CheckboxGroup，把 stashDiscover-ravend 塞进 groupId="menu-items"
    //      的 items —— 设置页于是出现一个和「短片 / 演员 / 标签」同款的原生开关；
    //   2) patch MainNavBar.MenuItems，自己读 menuItems 决定渲不渲染。
    // 用户视角和原生完全一致：勾掉只隐藏入口，直链 /plugins/stashDiscover-ravend 照样
    // 能打开（路由始终注册）。enableDiscoverPage 仍是「彻底停用」的总闸，优先
    // 级更高 —— 它在上面就 return 了，整个入口连注册都不会发生。
    var NAV_ID = "stashDiscover-ravend";
    // 首次 seed 完成后、Stash 的 configuration 查询还没刷新时的过渡位
    var forceNav = false;

    // CheckboxGroup 的 headingID 走 Stash 自己的 intl，插件 id 不在它的词典里，
    // 会原样回落到传入的字符串 —— 所以直接传当前语言的标签，中英各一份。
    function navHeading() { return tc("发现", "Discover"); }

    try {
      Api.patch.before("CheckboxGroup", function (props) {
        // 这段在 Stash 自己的 render 里跑，抛异常会把整个 UI 换成错误页，
        // 而且设置页跟着消失、无从恢复 → 出什么事都原样返回。
        try {
          if (!props || props.groupId !== "menu-items" || !Array.isArray(props.items)) return [props];
          var has = props.items.some(function (it) { return it && it.id === NAV_ID; });
          if (has) return [props];
          return [Object.assign({}, props, {
            items: props.items.concat([{ id: NAV_ID, headingID: navHeading() }]),
          })];
        } catch (e) {
          console.warn("[SDR] menu-items patch failed:", e);
          return [props];
        }
      });
    } catch (e) {
      console.warn("[SDR] CheckboxGroup patch unavailable:", e);
    }

    // 首次安装 seed 一次：新装的 Stash 不会把一个未知 id 放进 menuItems，不
    // seed 的话升级完入口直接消失，用户只会当成坏了。用插件配置里的 navSeeded
    // 记住「已经 seed 过」——之后再没勾上就是用户主动取消的，尊重它。
    //
    // 两个坑（binge 踩过，我们照抄）：
    //  · configurePlugin 是**整体替换** map 而不是合并，所以必须把读回来的
    //    配置整体带上；否则写一个 navSeeded 就把 jackettApiKey 之类全删了。
    //  · 这段在插件脚本加载时跑，不在 render 里 —— 用普通 fetch，别用 GQL hook。
    function seedNavOnce() {
      return callGQL("query{configuration{interface{menuItems}plugins}}").then(function (data) {
        var cfg = (data && data.configuration) || {};
        var items = ((cfg.interface || {}).menuItems) || [];
        if (items.indexOf(NAV_ID) !== -1) return null;      // 已经在菜单里
        var mine = ((cfg.plugins || {})[NAV_ID]) || {};
        if (mine.navSeeded) return null;                    // 用户主动取消过
        return callGQL(
          "mutation($items:[String!]){configureInterface(input:{menuItems:$items}){menuItems}}",
          { items: items.concat([NAV_ID]) }
        ).then(function () {
          return callGQL(
            "mutation($id:ID!,$input:Map!){configurePlugin(plugin_id:$id,input:$input)}",
            { id: NAV_ID, input: Object.assign({}, mine, { navSeeded: true }) }
          );
        }).then(function () { forceNav = true; });
      }).catch(function (e) {
        // 非致命：最坏情况入口不显示，用户还能在设置里手动勾上
        console.warn("[SDR] nav seed failed:", e);
      });
    }

    // 设置项类型从 NUMBER 改成 STRING 后的一次性清理：旧版 Stash 会把「没填」的
    // NUMBER 存成 0 —— 用户在设置页点过一次保存就落盘了。类型改了之后这个 0 还留着，
    // 设置页继续显示 0（正是要消除的误导），后端还会把 Jackett 超时压到 10 秒下限。
    // 只认 JSON number 的 0：用户手动输入的是字符串 "0"，那个 0 有语义
    //（Recent Window 里 0 = 不限），不能动。
    var LEGACY_ZERO_KEYS = ["recentDays", "jackettTimeout"];
    var CFG_MIGRATED_KEY = "SDR:cfgMigrated.v2";
    function dropLegacyZeros() {
      var done = false;
      try { done = localStorage.getItem(CFG_MIGRATED_KEY) === "1"; } catch (_) {}
      if (done) return;
      callGQL("query{configuration{plugins}}").then(function (data) {
        var mine = (((data || {}).configuration || {}).plugins || {})[NAV_ID] || {};
        var next = Object.assign({}, mine), changed = false;
        LEGACY_ZERO_KEYS.forEach(function (k) {
          if (typeof next[k] === "number" && next[k] === 0) { delete next[k]; changed = true; }
        });
        if (!changed) return null;
        // configurePlugin 是整体替换（同 seedNavOnce）：必须带上读回来的完整 map
        return callGQL(
          "mutation($id:ID!,$input:Map!){configurePlugin(plugin_id:$id,input:$input)}",
          { id: NAV_ID, input: next }
        );
      }).then(function () {
        try { localStorage.setItem(CFG_MIGRATED_KEY, "1"); } catch (_) {}
      }).catch(function (e) {
        // 非致命：最坏情况设置页继续显示 0，后端已把 0 当默认值处理
        console.warn("[SDR] legacy setting cleanup skipped:", e);
      });
    }

    // 串行：两者都读 plugins 再整体写回，并行会互相覆盖
    try {
      Promise.resolve(seedNavOnce()).then(dropLegacyZeros, dropLegacyZeros);
    } catch (e) { console.warn("[SDR] nav seed skipped:", e); }

    // 入口是否显示：以 Stash 的 menuItems 为准（和内置项同一判据）。读不到
    // 配置时一律当「显示」—— 绝不让入口因为一次读取失败而静默消失。
    // 注意 hook 必须在 try 之外按稳定顺序调用：它是在 Stash 自己的 render 帧里
    // 跑的，调用与否变了就是 hook 数量变化，直接崩。
    function navEnabled() {
      var hook = Api.GQL && Api.GQL.useConfigurationQuery;
      if (typeof hook !== "function") return true;   // 老版本没有这个 hook
      var data;
      try { data = hook().data; } catch (e) { return true; }
      var items = data && data.configuration && data.configuration.interface &&
        data.configuration.interface.menuItems;
      if (!items) return true;                        // 配置还没到手
      return items.indexOf(NAV_ID) !== -1 || forceNav;
    }

    // faSatelliteDish inline fallback, path from FA6 solid/satellite-dish.svg
    var SATELLITE_SVG =
      '<svg viewBox="0 0 512 512" fill="currentColor" aria-hidden="true" style="width:1em;height:1em;display:inline-block;vertical-align:-0.125em">' +
      '<path d="M192 32c0-17.7 14.3-32 32-32C383.1 0 512 128.9 512 288c0 17.7-14.3 32-32 32s-32-14.3-32-32C448 164.3 347.7 64 224 64c-17.7 0-32-14.3-32-32zM60.6 220.6L164.7 324.7l28.4-28.4c-.7-2.6-1.1-5.4-1.1-8.3c0-17.7 14.3-32 32-32s32 14.3 32 32s-14.3 32-32 32c-2.9 0-5.6-.4-8.3-1.1l-28.4 28.4L291.4 451.4c14.5 14.5 11.8 38.8-7.3 46.3C260.5 506.9 234.9 512 208 512C93.1 512 0 418.9 0 304c0-26.9 5.1-52.5 14.4-76.1c7.5-19 31.8-21.8 46.3-7.3zM224 96c106 0 192 86 192 192c0 17.7-14.3 32-32 32s-32-14.3-32-32c0-70.7-57.3-128-128-128c-17.7 0-32-14.3-32-32s14.3-32 32-32z"/></svg>';

    var _navUnread = dpCachedUnread(); // §10: restore the badge from the poll cache on hard refresh

    function navIcon(className) {
      if (FAS.faSatelliteDish) {
        return React.createElement(FontAwesomeIcon, { icon: FAS.faSatelliteDish, className: className });
      }
      return React.createElement("span", {
        className: "fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0",
        dangerouslySetInnerHTML: { __html: SATELLITE_SVG },
      });
    }

    // Nav item with unread badge; hides itself on "sdr:discover-disabled"
    // (stale localStorage cache said on, settings fetch corrected to off);
    // re-renders on "sdr:locale-changed" (first paint may precede locale init)
    // and "sdr:notify-changed" (§6.4 mute toggle hides the badge instantly).
    function DiscoverNavItem() {
      var s = React.useState(_navUnread);
      var lc = React.useState(0); // bump to re-render after locale/mute init
      React.useEffect(function () {
        var h = function (e) { _navUnread = (e && e.detail) || 0; s[1](_navUnread); };
        var off = function () { s[1](-1); };
        var loc = function () { lc[1](function (v) { return v + 1; }); }; // functional bump: the closure's lc[0] goes stale after the first fire
        window.addEventListener("sdr:unread-changed", h);
        window.addEventListener("sdr:discover-disabled", off);
        window.addEventListener("sdr:locale-changed", loc);
        window.addEventListener("sdr:notify-changed", loc);
        return function () {
          window.removeEventListener("sdr:unread-changed", h);
          window.removeEventListener("sdr:discover-disabled", off);
          window.removeEventListener("sdr:locale-changed", loc);
          window.removeEventListener("sdr:notify-changed", loc);
        };
      }, []);
      var unread = s[0];
      if (unread < 0) return null; // disabled mid-session
      var muted = notifyMuted();
      var showBadge = unread > 0 && !muted;
      var to = "/plugins/stashDiscover-ravend" + (showBadge ? "?view=follow" : "");
      return React.createElement(
        Nav.Link,
        { as: "div", eventKey: "/plugins/stashDiscover-ravend", className: "col-4 col-sm-3 col-md-2 col-lg-auto" },
        React.createElement(
          NavLink,
          {
            exact: true,
            to: to,
            activeClassName: "active",
            className: "btn minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center sdr-nav-item",
          },
          navIcon("fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0"),
          React.createElement("span", null, tc("发现", "Discover")),
          showBadge
            ? React.createElement("span", { className: "sdr-nav-badge" }, unread > 99 ? "99+" : String(unread))
            : null
        )
      );
    }

    // Route shell: renders the real page from window.SDR.discoverMount once
    // discover.js signals ready; loading dots before that; a note if the
    // setting turned out to be off. Readiness has TWO channels: the
    // "sdr:discover-ready" event (fast path) and a direct flag poll (safety
    // net) — React runs passive effects after commit, so on a hard refresh
    // the event can fire in that gap, before the listener attaches, and the
    // shell would wait forever. The poll also degrades to an error + retry
    // if the module never arrives (~30s) and keeps watching, so a retry
    // that lands still flips the page.
    function DiscoverRouteShell() {
      var s = React.useState(SDR.discoverMount ? 1 : 0);
      var att = React.useState(0); // retry counter: re-arms the poll
      React.useEffect(function () {
        var ready = function () { s[1](SDR.discoverMount ? 1 : 0); };
        var off = function () { s[1](-1); };
        window.addEventListener("sdr:discover-ready", ready);
        window.addEventListener("sdr:discover-disabled", off);
        var ticks = 0;
        var poll = setInterval(function () {
          if (SDR.discoverMount) { s[1](1); return; }
          // 30s (150 × 200ms) before declaring failure. It used to be 20s: on
          // a busy Stash the injected page can take longer than that to be ready,
          // 于是停在「模块加载失败」，用户刷新一次就好了（论坛反馈 2026-10-29）。
          // 只等这一次，不做「30s 后再等 60s」的二次加长。
          if (++ticks > 150) s[1](function (v) { return v === -1 ? v : -2; }); // never downgrade the "disabled" note
        }, 200);
        return function () {
          clearInterval(poll);
          window.removeEventListener("sdr:discover-ready", ready);
          window.removeEventListener("sdr:discover-disabled", off);
        };
      }, [att[0]]);
      var st = s[0];
      if (st < 0) {
        if (st === -2 && !SDR.discoverMount) {
          var retry = function () { s[1](0); att[1](function (v) { return v + 1; }); injectDiscoverScript(true); };
          return React.createElement(
            "div",
            { className: "sdr-dp-page" },
            React.createElement(
              "div",
              { className: "sdr-dp-state" },
              tc("发现页模块 30 秒内没有加载完成，重试通常就好了。", "The Discover page module did not load within 30 seconds — retrying usually fixes it."),
              React.createElement("button", { className: "sdr-dp-retry", onClick: retry }, tc("重试", "Retry"))
            )
          );
        }
        return React.createElement(
          "div",
          { className: "sdr-dp-page" },
          React.createElement("div", { className: "sdr-dp-state" }, tc("发现页已在设置中关闭，刷新浏览器后入口不再显示。", "The Discover page is disabled in settings; the entry disappears after a browser refresh."))
        );
      }
      if (st === 0 || !SDR.discoverMount) {
        return React.createElement(
          "div",
          { className: "sdr-dp-page" },
          React.createElement("div", {
            className: "sdr-dp-state",
            dangerouslySetInnerHTML: {
              __html: '<span class="sdr-dp-loading-dots"><i></i><i></i><i></i></span>',
            },
          })
        );
      }
      return React.createElement(SDR.discoverMount);
    }

    try {
      // before-hook 合并进 props.children（binge 的做法）：after-hook 只能改已经
      // 渲染出来的结果，遇到同样在 after 上重建 children 的插件会互相覆盖。
      // 这个回调跑在 Stash 顶层 error boundary 之下，抛异常 = 整站白屏，
      // 所以内部全部 try/catch，任何失败都原样返回。
      Api.patch.before("MainNavBar.MenuItems", function (props) {
        try {
          if (!props) return [props];
          if (!navEnabled()) return [props];
          var children = React.Children.toArray(props.children);
          var has = children.some(function (c) { return c && c.type === DiscoverNavItem; });
          if (has) return [props];
          children.push(React.createElement(DiscoverNavItem, { key: "sdr-discover" }));
          return [Object.assign({}, props, { children: children })];
        } catch (e) {
          console.warn("[SDR] nav patch failed:", e);
          return [props];
        }
      });
      Api.register.route("/plugins/stashDiscover-ravend", DiscoverRouteShell);
    } catch (e) {
      console.warn("[SDR] discover entry registration failed:", e);
    }
  })();

  // ─── Discover page: switch-gated dynamic load ────────────────────────────
  // discover.js is injected ONLY when the enableDiscoverPage setting is on, so
  // a disabled install pays nothing for it: no script parse, no page code, no
  // queries. The nav entry + route shell above are registered synchronously
  // from the localStorage cache (fast path); the async settings fetch below
  // refreshes the cache and corrects within one load. URL note: Stash only
  // serves plugin files declared in yml ui.* — discover.js goes through the
  // ui.assets root mapping at /plugin/{id}/assets/discover.js with the
  // correct JS MIME type (tagMerge/oStats precedent).
  var _discoverInjected = false;

  function injectDiscoverScript(force) {
    if (_discoverInjected && !force) return;
    _discoverInjected = true;
    var s = document.createElement("script");
    // assets 端点不带缓存头（/javascript、/css 端点是 no-cache+ETag，每次刷新
    // 都会 revalidate），无版本参数的 URL 会被浏览器启发式缓存——插件更新后
    // 用户看到的还是旧 discover.js（2026-10-25 实测踩坑）。时间戳参数强制
    // 每次文档加载都拉新，与 ui.* 文件的 no-cache 语义对齐。
    s.src = appUrl("/plugin/" + PLUGIN_ID + "/assets/discover.js?t=" + Date.now());
    s.onerror = function () {
      console.warn("[SDR] discover.js failed to load — check the plugin directory");
    };
    document.head.appendChild(s);
  }

  function maybeLoadDiscover() {
    var cachedOn = discoverCachedOn();
    if (cachedOn) injectDiscoverScript(); // immediate: lands in the early script wave
    getPluginSettings().then(function (settings) {
      var on = settings && settings.enableDiscoverPage;
      // Stash only records plugin settings the user has touched: a fresh
      // install (or a never-touched switch) has no entry at all, and the yml
      // default is true — treat missing as ON, matching "On by default".
      if (on === undefined || on === null) on = true;
      if (on === "true") on = true;   // defensive: some Stash versions map booleans to strings
      if (on === "false") on = false;
      try { localStorage.setItem(DISCOVER_CACHE_KEY, on ? "1" : "0"); } catch (_) {}
      if (on) {
        if (!cachedOn) injectDiscoverScript(); // cache was stale-off; entry shows after next reload
      } else if (cachedOn) {
        // cache said on but the switch is off: hide the already-registered
        // entry now; next load skips registration entirely.
        window.dispatchEvent(new CustomEvent("sdr:discover-disabled"));
      }
    }).catch(function (e) {
      console.warn("[SDR] discover setting check failed:", e);
    });
  }

  // ─── 贴顶所需的环境值（§P6 / 用户 2026-10-29）────────────────────────────
  // 桌面端 Stash 顶栏是 position:fixed、z-index 1030，贴在屏幕顶部（实测
  // 48.75px）——sticky 用 top:0 会被它整个盖住，所以要把它的高度写进
  // --sdr-stick-top。
  //
  // 但移动端这个 fixed 顶栏贴在屏幕**底部**（390×844 实测：top 759 / 高 85，
  // 底部导航条），顶部根本没有遮挡物，算上它就是凭空空出一大截（用户
  // 2026-10-30「移动端会距离顶部空出一节」）。所以判据不是「fixed 就加」，
  // 而是「fixed 且在屏幕顶部」才加 —— 用 rect.top 判断，横竖屏 / 旋转 / 缩放
  // 都自动跟着变，不需要写媒体查询。
  //
  // 底色不在这里管：原生 `.filtered-list-toolbar` 自带 background-color，按主题
  // 编译进 CSS（Dark rgb(32,43,51) / Light 另一份同值产物），盖上去反而会在切
  // 主题后停在旧色（用户 2026-10-30 指出）。
  function syncStickyEnv() {
    var nav = document.querySelector("nav.top-nav") || document.querySelector("nav.navbar");
    if (!nav) return;
    var r = nav.getBoundingClientRect();
    // 高度 0 = 脚本比 SPA 先就绪，还没布局。这时不要写，免得把上次量到的
    // 真实值盖成 0。
    if (!r.height) return;
    var pinnedTop = getComputedStyle(nav).position !== "static" && r.top <= 8;
    document.documentElement.style.setProperty(
      "--sdr-stick-top", (pinnedTop ? Math.round(r.height) : 0) + "px");
  }

  // ─── 插件设置页「测试」按钮（用户 2026-11-02）─────────────────────────────
  // 注入照 External Player Launcher 1.2.0 的路子：patch SettingGroup，只对
  // pluginID 是自己那张卡片动手，把按钮插到卡片头部「插件论坛链接」按钮的左边。
  // 不走 yml settings：那里只能出 STRING/BOOLEAN 输入框，出不了按钮。
  // 本块不受 enableDiscoverPage 影响 —— 关掉发现页的人照样要能测连接。
  (function mountSettingsTestButton() {
    var Api = window.PluginApi;
    if (!Api || !Api.patch || !Api.React) return;
    var React = Api.React;
    var ReactDOM = Api.ReactDOM;
    // Stash 的 PluginApi.components 里没有 Button（External Player Launcher 取的是
    // 这个位置，在本版本拿到 undefined，按钮就静默不出现）—— 按钮在 Bootstrap 里。
    var Bootstrap = (Api.libraries || {}).Bootstrap || {};
    var Button = Bootstrap.Button || (Api.components || {}).Button;
    if (!Button || !ReactDOM || typeof ReactDOM.createPortal !== "function") return;
    // 图标：Stash 暴露的是 ReactFontAwesome（组件）+ FontAwesomeSolid（图标定义），
    // 不是 FontAwesome 一个包。缺了就不画图标，按钮照常可用。
    var FAComp = (Api.libraries || {}).ReactFontAwesome || {};
    var FASolid = (Api.libraries || {}).FontAwesomeSolid || {};
    var FaIcon = FAComp.FontAwesomeIcon;
    var faFlask = FASolid.faFlask;

    // 在 React 元素树里找第一个满足 predicate 的节点，按 position 插入。
    // 跟 External Player Launcher 同一套写法：Stash 的设置卡片没有可用的
    // 插槽，只能在 render 结果上就地改 children。
    function injectIntoTree(node, predicate, position, newEl) {
      if (!node || !node.props) return false;
      if (predicate(node) && (position === "appendChild" || position === "prependChild")) {
        var c = node.props.children;
        var arr = !c ? [] : (Array.isArray(c) ? c : [c]);
        if (position === "appendChild") arr.push(newEl); else arr.unshift(newEl);
        node.props.children = arr;
        return true;
      }
      var children = node.props.children;
      if (!children) return false;
      if (!Array.isArray(children) && predicate(children)) {
        children = node.props.children = [children];
      }
      if (Array.isArray(children)) {
        for (var i = 0; i < children.length; i++) {
          if (!children[i]) continue;
          if (predicate(children[i])) {
            if (position === "before") { children.splice(i, 0, newEl); return true; }
            if (position === "after") { children.splice(i + 1, 0, newEl); return true; }
            return injectIntoTree(children[i], function () { return true; }, position, newEl);
          }
          if (injectIntoTree(children[i], predicate, position, newEl)) return true;
        }
      } else {
        return injectIntoTree(children, predicate, position, newEl);
      }
      return false;
    }

    function TestRow(props) {
      var it = props.item || {};
      return React.createElement("div", { className: "sdr-test-row " + (it.ok ? "is-ok" : "is-bad") },
        React.createElement("span", { className: "sdr-test-mark" }, it.ok ? "✓" : "✗"),
        React.createElement("div", { className: "sdr-test-body" },
          React.createElement("div", { className: "sdr-test-name" }, String(it.label || "")),
          React.createElement("div", { className: "sdr-test-detail" }, String(it.detail || "")),
          it.hint ? React.createElement("div", { className: "sdr-test-hint" }, String(it.hint)) : null
        )
      );
    }

    function TestDialog(props) {
      var st = props.state;
      function close(e) { if (e && e.target !== e.currentTarget) return; props.onClose(); }
      var body;
      if (st.loading) {
        body = React.createElement("div", { className: "sdr-test-wait" },
          React.createElement("span", { className: "sdr-dp-loading-dots" },
            React.createElement("i"), React.createElement("i"), React.createElement("i")),
          React.createElement("span", null, tc("测试中…", "Testing…")));
      } else if (st.error) {
        body = React.createElement("div", { className: "sdr-test-err" }, st.error);
      } else {
        body = (st.items || []).map(function (it, i) {
          return React.createElement(TestRow, { key: i, item: it });
        });
      }
      var foot = React.createElement("div", { className: "sdr-test-foot" },
        React.createElement(Button, { variant: "secondary", onClick: props.onRun, disabled: st.loading },
          tc("重新测试", "Test again")),
        React.createElement(Button, { variant: "primary", onClick: props.onClose },
          tc("关闭", "Close")));
      return ReactDOM.createPortal(
        React.createElement("div", { className: "sdr-test-overlay", onClick: close },
          React.createElement("div", { className: "sdr-test-panel", role: "dialog" },
            React.createElement("div", { className: "sdr-test-title" }, tc("连接测试", "Connection test")),
            React.createElement("div", { className: "sdr-test-list" }, body),
            foot)),
        document.body);
    }

    function TestButton() {
      var s1 = React.useState(false), open = s1[0], setOpen = s1[1];
      var s2 = React.useState({ loading: false, items: null, error: null }), state = s2[0], setState = s2[1];

      function run() {
        setState({ loading: true, items: null, error: null });
        runLocalizedOp({ mode: "test" }).then(function (r) {
          var out = r;
          if (typeof out === "string") { try { out = JSON.parse(out); } catch (_) {} }
          if (out && out.error) throw new Error(String(out.error));
          setState({ loading: false, items: (out && out.items) || [], error: null });
        }).catch(function (e) {
          setState({ loading: false, items: null, error: pluginErrorMessage(e) });
        });
      }

      function openIt() {
        setOpen(true);
        if (!state.items && !state.loading) run();
      }
      // 刻意用 <a> 而不是 <button>：Collapsable Plugin Settings 把插件卡片头部
      // 里「最后一个 button」认成启用开关，插进去的 button 会被它改造成开关
      // （按钮被压成 39px 的滑块，点击也变成启用/禁用）。<a> 不进那个选择器。
      // 配色交给主题：btn-primary 跟 External Player Launcher 的「设置」一致
      // （用户 2026-11-02 反馈 btn-secondary 是灰的、不跟主题走）。
      var trigger = React.createElement("a", {
        className: "btn btn-primary sdr-test-btn",
        role: "button",
        tabIndex: 0,
        onClick: function (e) { e.preventDefault(); openIt(); },
        onKeyDown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } },
      },
        (FaIcon && faFlask) ? React.createElement(FaIcon, { icon: faFlask, className: "sdr-test-ico" }) : null,
        tc("测试", "Test"));

      return React.createElement(React.Fragment, null,
        trigger,
        open ? React.createElement(TestDialog, {
          state: state, onClose: function () { setOpen(false); }, onRun: run,
        }) : null);
    }

    try {
      Api.patch.after("SettingGroup", function (props, _ctx, original) {
        // 这段跑在 Stash 自己的 render 里，抛异常会把整页换成错误页（设置页
        // 跟着消失、无从恢复）→ 出什么事都原样返回。
        try {
          var kids = props && props.children;
          var owner = Array.isArray(kids) ? kids[1] : null;
          var pid = owner && owner.props && owner.props.pluginID;
          if (pid !== PLUGIN_ID) return original;
          var el = React.createElement(TestButton, null);
          // 位置：卡片头部「插件论坛链接」按钮的左边（用户 2026-11-02，对齐
          // External Player Launcher 的「设置」）。那个链接是带 href 的
          // Bootstrap Button，认 type.displayName + props.href 就能精确定位，
          // 不会误命中旁边的启用开关。
          var placed = injectIntoTree(props.topLevel,
            function (n) {
              return n && n.type && n.type.displayName === "Button" &&
                n.props && n.props.href;
            },
            "before", el);
          // 兜底：将来 Stash 改版去掉论坛链接按钮时，挂到头部末尾（上一版行为）。
          if (!placed && props.topLevel && props.topLevel.props) {
            var c = props.topLevel.props.children;
            props.topLevel.props.children = (Array.isArray(c) ? c : [c]).concat([el]);
          }
        } catch (e) {
          console.warn("[SDR] settings test button inject failed:", e);
        }
        return original;
      });
    } catch (e) {
      console.warn("[SDR] SettingGroup patch failed:", e);
    }
  })();

  function initPlugin() {
    console.log("[SDR] stashDiscover-ravend v" + PLUGIN_VERSION + " loaded");
    syncStickyEnv();
    // 顶栏是 SPA 挂载的，首次可能还不在 DOM 里 → 隔几拍再量两次
    [400, 1200, 3000].forEach(function (t) { setTimeout(syncStickyEnv, t); });
    setupObservers();
    var _resizeTimer = null;
    window.addEventListener("resize", function () {
      syncStickyEnv();
      clearTimeout(_resizeTimer);
      _resizeTimer = setTimeout(layoutCardGrid, 150);
    });
    // 横竖屏切换时 Stash 把导航栏从底部挪到顶部（或反过来），resize 不一定
    // 每次都跟着来，单独再量一次
    window.addEventListener("orientationchange", function () {
      setTimeout(syncStickyEnv, 250);
    });
    if (isPerformerPath(window.location)) {
      setTimeout(ensureTabInjected, 300);
      setTimeout(ensureTabInjected, 1000);
    }
    maybeLoadDiscover();
    pollFollowed(); // §6.4: follow-up check on Stash open, 6h-throttled inside
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPlugin);
  } else {
    initPlugin();
  }
