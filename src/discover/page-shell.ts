/**
 * The page shell: the chrome built once at mount (head, tabs, filter row,
 * selection bar, view toggles, card-size slider, the "more" panel) and the
 * render machine that keeps it in step with the state.
 *
 * `render()` repaints the chrome and then the content: the content area is
 * rebuilt for every view, while the chrome nodes survive and only change
 * classes, labels and disabled states.
 */
import { t } from "@/lib/i18n";
import {
  appUrl,
  brandNameWith,
  layoutCardGrid,
  syncStickyEnv,
  toast,
} from "./bridge";
import { sweepOrphanCaches } from "./data/cache";
import { disposeAllReact } from "./render/react-roots";
import { doRefresh, ensureData, viewDataKeys } from "./page-data";
import {
  applySelMarks,
  bindSelInteractions,
  exitSel,
  syncSelBar,
} from "./selection";
import { dpPrefs, pageState as _dp, toNum } from "./state";
import { emitUnread } from "./stores";
import { applyBadgePrefs } from "./ui/badges";
import { el, icons as I, relTime } from "./ui/dom";
import { errText } from "./ui/status";
import { renderDrill } from "./views/drill";
import { renderFollow } from "./views/follow";
import { renderIgnored } from "./views/ignored";
import { EXTRA_VIEWS, VIEWS } from "./views/nav";
import { renderOverview } from "./views/overview";
import { renderPerfFilter, renderStudioFilter } from "./views/perf-panel";
import { renderPerformers } from "./views/performers";
import { renderSettings } from "./views/settings";

/** The follow tab's badge, driven by the poll and the unread event. */
let unread = 0;
/** The dataset the last recompute ran against, so one dataset paints once. */
let unreadDataRef: unknown = null;

/** The nav badge count arrives from the main bundle through an event. */
export function setUnread(count: number): void {
  unread = count;
  syncTabDot();
}

// ═══ 页面挂载 + 渲染机（chrome 一次构建；内容区按状态重建）════════════════
export function mountPage(root: HTMLElement): void {
  disposeAllReact();
  root.innerHTML = "";
  const refs = _dp.refs;
  // 贴顶 offset 每次挂载重算：--sdr-stick-top 若在插件脚本早期量到 0，
  // 多选态 sticky 会被 Stash 顶栏整个盖住（用户 2026-10-29 反馈）
  syncStickyEnv();

  // 缓存维护（§3.3）：先扫掉升级遗留的旧版本缓存键，再决定要不要读缓存
  sweepOrphanCaches();

  // URL ?view=xxx 只认首次（导航角标→关注视图）；后续变化交给 init 的巡检
  try {
    const m0 = /[?&]view=([a-z]+)/i.exec(String(window.location.search || ""));
    const v0 = m0 && String(m0[1]).toLowerCase();
    if (v0 && (EXTRA_VIEWS[v0] || VIEWS.some((x) => x.id === v0)))
      _dp.view = v0;
    locSearchSeen = String(window.location.search || "");
  } catch (_) {}

  // 初始状态：持久化偏好回填（先于工具栏构建，保证 select 初值正确）
  const prefs = dpPrefs();
  if (prefs.sort) _dp.sort = String(prefs.sort);
  const cs = toNum(prefs.csize, 1);
  _dp.csize = cs >= 0 && cs <= 2 ? cs : 1;
  refs.page = root;

  // ── 页头行（§3.1.1）：标题 + meta chips + 刷新 + 相对时间 ──
  const head = el("div", "sdr-dp-head");
  const title = el(
    "h2",
    "sdr-dp-title",
    '<svg viewBox="0 0 512 512" fill="currentColor" aria-hidden="true"><path d="M192 32c0-17.7 14.3-32 32-32C383.1 0 512 128.9 512 288c0 17.7-14.3 32-32 32s-32-14.3-32-32C448 164.3 347.7 64 224 64c-17.7 0-32-14.3-32-32zM60.6 220.6L164.7 324.7l28.4-28.4c-.7-2.6-1.1-5.4-1.1-8.3c0-17.7 14.3-32 32-32s32 14.3 32 32s-14.3 32-32 32c-2.9 0-5.6-.4-8.3-1.1l-28.4 28.4L291.4 451.4c14.5 14.5 11.8 38.8-7.3 46.3C260.5 506.9 234.9 512 208 512C93.1 512 0 418.9 0 304c0-26.9 5.1-52.5 14.4-76.1c7.5-19 31.8-21.8 46.3-7.3zM224 96c106 0 192 86 192 192c0 17.7-14.3 32-32 32s-32-14.3-32-32c0-70.7-57.3-128-128-128c-17.7 0-32-14.3-32-32s14.3-32 32-32z"/></svg>' +
      "<span>" +
      t("dp.shell.title") +
      "</span>"
  );
  refs.title = title;
  head.appendChild(title);
  refs.chips = el("span", "sdr-dp-chips");
  head.appendChild(refs.chips);
  // 顺序：状态文字在前、刷新按钮在后。刷新按钮固定贴最右，状态文字靠
  // margin-left:auto 吸在按钮左侧 —— 文字从「刚刚更新」变成「12 分钟前」
  // 只向左生长，按钮不会被推着跑（用户 2026-10-27）
  refs.updated = el("span", "sdr-dp-updated");
  head.appendChild(refs.updated);
  refs.refresh = el(
    "button",
    "sdr-dp-refresh",
    I.refresh + "<span>" + t("dp.shell.refresh") + "</span>"
  );
  refs.refresh.type = "button";
  refs.refresh.setAttribute("aria-label", t("dp.shell.refreshAria"));
  refs.refresh.addEventListener("click", doRefresh);
  head.appendChild(refs.refresh);
  root.appendChild(head);

  // 窄屏（≤480）：隐藏刷新按钮，「logo + 发现 + 状态文字」整块可点刷新；
  // 右侧空白不绑定点击（既不误触，也保住 ← 的指向意义 — 用户 2026-10-27）
  function narrowRefresh() {
    if (window.innerWidth > 480) return;
    doRefresh();
  }
  title.addEventListener("click", narrowRefresh);
  refs.updated.addEventListener("click", narrowRefresh);
  title.addEventListener("keydown", (e) => {
    if (window.innerWidth > 480) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      doRefresh();
    }
  });
  const mqNarrow = window.matchMedia
    ? window.matchMedia("(max-width: 480px)")
    : null;
  function syncHeadA11y() {
    if (!mqNarrow || mqNarrow.matches) {
      title.setAttribute("role", "button");
      title.setAttribute("tabindex", "0");
      title.setAttribute("aria-label", t("dp.shell.refreshAria"));
    } else {
      title.removeAttribute("role");
      title.removeAttribute("tabindex");
      title.removeAttribute("aria-label");
    }
  }
  syncHeadA11y();
  mqNarrow?.addEventListener("change", syncHeadA11y);

  // ── 滑动开关组（§3.1.2）：7 模块 + 右侧独立设置 ──
  const tabs = el("div", "sdr-dp-tabs");
  refs.tabs = tabs;
  VIEWS.forEach((v) => {
    const b = el<HTMLButtonElement>(
      "button",
      "sdr-dp-tab" + (_dp.view === v.id ? " on" : ""),
      v.icon + "<span>" + t(v.label) + "</span>"
    );
    b.type = "button";
    b.dataset.view = v.id;
    b.addEventListener("click", () => {
      switchView(v.id);
    });
    tabs.appendChild(b);
  });
  const setBtn = el<HTMLButtonElement>(
    "button",
    "sdr-dp-tab set",
    I.settings + "<span>" + t("dp.shell.settings") + "</span>"
  );
  setBtn.type = "button";
  setBtn.dataset.view = "settings";
  setBtn.addEventListener("click", () => {
    switchView("settings");
  });
  tabs.appendChild(setBtn);
  root.appendChild(refs.tabs);

  applyCardSize();
  applyBadgePrefs();

  // ── 内容区 ──
  refs.content = el("div", "sdr-dp-content");
  bindSelInteractions(refs.content);
  root.appendChild(refs.content);

  bindResize();
  ensureData(viewDataKeys(_dp.view));
  render();
}

// 窗口宽度变化 → 总览模块行数重算（trimRows 依赖实际布局宽度）。
// 只绑一次；页面卸载后（content 脱离文档）监听自动变空操作。
// 高度变化一律忽略：移动端浏览器地址栏的隐藏/显示只改视口高度，列数不会变，
// 但重渲染会把内容清空、滚动位置归零 —— 表现就是「上划时页面突然跳回顶部」
// （用户 2026-11-01 手机 Chrome 实测，触发条件正是地址栏收起/展开）。
let _resizeBound = false;
function bindResize() {
  if (_resizeBound) return;
  _resizeBound = true;
  let t: ReturnType<typeof setTimeout> | undefined;
  let lastW = window.innerWidth;
  window.addEventListener("resize", () => {
    const c = _dp.refs.content;
    if (!c?.isConnected) return;
    const w = window.innerWidth;
    if (Math.abs(w - lastW) < 2) return; // 纯高度变化（地址栏）→ 不动
    lastW = w;
    clearTimeout(t);
    t = setTimeout(() => {
      if (_dp.refs.content?.isConnected && _dp.view === "overview") render();
    }, 200);
  });
}

// 导航角标跳转带 ?view=follow（stashDiscover-ravend.js NavLink to），但原先从不解析
// → 有角标时也落在总览（用户 2026-10-27 修）。React Router 改 search 不重挂载
// 本页，故除首次挂载外，再靠 location 巡检兜住"已在页内点击导航"的情况。
let locSearchSeen: string | null = null;
export function syncViewFromLocation() {
  let s = "";
  try {
    s = String(window.location.search || "");
  } catch (_) {
    return;
  }
  if (s === locSearchSeen) return;
  locSearchSeen = s;
  const m = /[?&]view=([a-z]+)/i.exec(s);
  const v = m && String(m[1]).toLowerCase();
  if (!v) return;
  const ok = !!EXTRA_VIEWS[v] || VIEWS.some((x) => x.id === v);
  if (!ok || _dp.view === v) return;
  _dp.view = v;
  _dp.page = 1;
  ensureData(viewDataKeys(v));
  render();
}

export function switchView(view: string): void {
  if (_dp.sel.busy) {
    toast(t("dp.shell.busy"));
    return;
  }
  // 换视图 = 换数据集，选择集必须清掉（§13.3 控件去留的同一判据）
  if (_dp.sel.on) exitSel();
  _dp.view = view;
  _dp.page = 1;
  ensureData(viewDataKeys(view));
  render();
  try {
    const root = _dp.refs.content;
    if (root?.closest(".sdr-dp-page"))
      window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (_) {}
}

// ── 渲染机：syncChrome（页头/开关状态）+ renderContent（按视图）──
// 场景卡档位写 .sdr-dp-page 的 data-csize，列宽由 CSS 变量 --sdr-card-min
// 接管（160/210/300；≤480 重映射 100/155/265）。
function applyCardSize() {
  const p = _dp.refs.page;
  if (p) p.setAttribute("data-csize", String(_dp.csize));
  // 演员弹层挂在 document.body 上（不在 .sdr-dp-page 作用域内），拿不到页面
  // 上的档位变量，要单独写一份；弹层开着时若档位变化也同步一次（用户 2026-10-28）
  document.querySelectorAll(".sdr-dp-modal-scenes").forEach((node) => {
    node.setAttribute("data-csize", String(_dp.csize));
  });
}

// ── 场景卡角标（用户 2026-10-28）─────────────────────────────────────────
// 三项都是纯 CSS 开关：只切 .sdr-dp-page / 弹层上的 data-* 属性，不重建卡片
// （重建会打断弹层、丢滚动位置）。作用范围仅限发现页与演员弹层，演员详情
// 「发现」tab 不经过这些选择器，保持原样。
// "tr" 右上（默认）/ "tl" 左上 / "none" 隐藏。布尔值是上一版未发版实现的残留，
// 顺手归一以免旧 localStorage 让下拉落到空值。
export function render() {
  const refs = _dp.refs;
  if (!refs.content) return;
  syncChrome();
  renderContent();
}

// follow tab 红点：原实现只在「有事件到达」时挂/摘，页面重建 tabs 或事件
// 早于挂载时状态就丢了（用户 2026-10-27 修）。改为渲染态驱动，事件只更新数字。
export function syncTabDot() {
  const tabs = _dp.refs.tabs;
  if (!tabs) return;
  const tab = tabs.querySelector('.sdr-dp-tab[data-view="follow"]');
  if (!tab) return;
  let dot = tab.querySelector<HTMLElement>(".sdr-dp-tab-dot");
  if (unread > 0) {
    if (!dot) {
      dot = document.createElement("i");
      dot.className = "sdr-dp-tab-dot";
      tab.appendChild(dot);
    }
    dot.title = t("dp.shell.unreadTitle", { n: unread });
  } else if (dot) {
    dot.remove();
  }
}

export function syncChrome() {
  const refs = _dp.refs,
    d = _dp.d.latest as {
      latest?: unknown[];
      preview?: unknown[];
      linkedCount?: number;
      source: { endpoint: string; name?: string };
    } | null;
  // 数据换了一批 → 主动按当前关注口径重算一次未读，避免"页内显示 5 部未读、
  // tab 红点却是 0"（红点原仅由事件驱动，页面刚加载时没有事件 — 用户 2026-10-27）
  if (d && d !== unreadDataRef) {
    unreadDataRef = d;
    setTimeout(emitUnread, 0);
  }
  // meta chips（§3.1.1）
  if (refs.chips) {
    if (!d) refs.chips.innerHTML = "";
    else {
      const n = (d.latest || []).length + (d.preview || []).length;
      refs.chips.innerHTML =
        '<span class="sdr-dp-chip"><b>' +
        n +
        "</b> " +
        t("dp.shell.chipNewScenes") +
        "</span>" +
        '<span class="sdr-dp-chip"><b>' +
        (d.linkedCount || 0) +
        "</b> " +
        t("dp.shell.chipLinked") +
        "</span>" +
        '<span class="sdr-dp-chip">' +
        t("dp.shell.chipSource") +
        " <b>" +
        brandNameWith(d.source.endpoint, d.source.name) +
        "</b></span>";
    }
  }
  // 窄屏刷新反馈：状态文字变「更新中…」+ 标题图标旋转（用户 2026-10-27）
  if (refs.updated) {
    refs.updated.textContent = _dp.refreshing
      ? t("dp.shell.updating")
      : relTime(_dp.fetchedAt);
    refs.updated.setAttribute("aria-busy", _dp.refreshing ? "true" : "false");
  }
  if (refs.title) {
    const tsvg = refs.title.querySelector("svg");
    if (tsvg) tsvg.classList.toggle("spinning", !!_dp.refreshing);
  }
  if (refs.refresh) {
    refs.refresh.disabled = _dp.refreshing;
    const svg = refs.refresh.querySelector("svg");
    if (svg) svg.classList.toggle("spinning", _dp.refreshing);
  }
  if (refs.tabs) {
    refs.tabs.querySelectorAll(".sdr-dp-tab").forEach((t) => {
      (t as HTMLElement).classList.toggle(
        "on",
        (t as HTMLElement).dataset.view === _dp.view
      );
    });
    syncTabDot();
  }
  // The selection bar needs the same repaint when selection is on; it is
  // currently not mounted (see doc/todo.md), so this is a no-op until it is.
  if (_dp.sel.on) syncSelBar();
}

function renderContent() {
  const c = _dp.refs.content;
  if (!c) return;
  disposeAllReact();
  c.innerHTML = "";
  ensureData(viewDataKeys(_dp.view));
  // 没配 stash-box 是全局状态：原先 6 个模块各挂一条「未配置」+ 重试，一屏
  // 重复 6 遍且没有去处提示。这里收敛成一条带「打开设置」的提示（用户 2026-10-28）。
  // 有旧数据时不挡（缓存还能看），仍走各模块内的行内提示。
  if (
    _dp.view !== "settings" &&
    _dp.view !== "ignored" &&
    !_dp.d.latest &&
    _dp.err.latest &&
    (_dp.err.latest as { sdrKind?: string }).sdrKind === "no-box"
  ) {
    const nb = el("div", "sdr-dp-state");
    nb.innerHTML = errText(_dp.err.latest);
    const nbActs = el("div", "sdr-dp-state-acts");
    const nbRetry = el<HTMLButtonElement>(
      "button",
      "sdr-dp-retry",
      "Retry"
    );
    nbRetry.type = "button";
    nbRetry.addEventListener("click", () => {
      _dp.err.latest = null;
      ensureData(viewDataKeys(_dp.view), true);
    });
    nbActs.appendChild(nbRetry);
    const nbSet = el<HTMLButtonElement>(
      "button",
      "sdr-dp-retry ghost",
      "Open settings"
    );
    nbSet.type = "button";
    nbSet.addEventListener("click", () => {
      window.open(appUrl("/settings"), "_blank", "noopener,noreferrer");
    });
    nbActs.appendChild(nbSet);
    nb.appendChild(nbActs);
    c.appendChild(nb);
    return;
  }
  switch (_dp.view) {
    case "overview":
      renderOverview(c);
      break;
    case "follow":
      renderFollow(c);
      break;
    case "latest":
    case "preview":
    case "trending":
    case "studios":
      renderDrill(c, _dp.view);
      break;
    case "performers":
      renderPerformers(c);
      break;
    case "perfFilter":
      renderPerfFilter(c);
      break;
    case "studioFilter":
      renderStudioFilter(c);
      break;
    case "ignored":
      renderIgnored(c);
      break;
    case "settings":
      renderSettings(c);
      break;
    default:
      renderOverview(c);
  }
  layoutCardGrid();
  // 多选态跨渲染保持：切网格/列表、批量入库后列表刷新都要重新打标记
  applySelMarks();
  if (_dp.sel.on) syncSelBar();
}
