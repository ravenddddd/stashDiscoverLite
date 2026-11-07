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
  pollFollowed,
  syncStickyEnv,
  toast,
} from "./bridge";
import { sweepOrphanCaches } from "./data/cache";
import { doRefresh, ensureData, viewDataKeys } from "./page-data";
import {
  applySelMarks,
  batchFollowSelected,
  batchIgnoreSelected,
  bindSelInteractions,
  enterSel,
  exitSel,
  selAllPage,
  syncSelBar,
} from "./selection";
import { dpPrefs, dpSetPrefs, pageState as _dp, toNum } from "./state";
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
  if (prefs.mode === "list" || prefs.mode === "grid") _dp.mode = prefs.mode;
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

  // ── 筛选行（§3.1.3 贯穿所有视图；搜索框限宽 + 居中 — 用户 2026-10-23 确认）──
  // 布局见 stashDiscover-ravend.css：单行优先（nowrap，搜索框先缩），真放不下时由
  // syncToolbar 打 .is-collapsed，收成「搜索框 + 更多按钮」（用户 2026-10-28）
  const bar = el("div", "sdr-dp-toolbar");
  refs.bar = bar;
  const search = document.createElement("input");
  refs.search = search;
  search.type = "search";
  search.className = "grow";
  search.placeholder = t("dp.shell.search");
  search.value = _dp.search;
  let debounceT: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener("input", () => {
    clearTimeout(debounceT);
    debounceT = setTimeout(() => {
      _dp.search = search.value;
      _dp.page = 1;
      render();
    }, 250);
  });
  bar.appendChild(refs.search);

  // ── 多选工具栏（§13.3）：同一个 .sdr-dp-toolbar 原地变身 ──
  // 不新增固定条：进入多选后搜索框 / 排序 / 数据源 / 每页 / 卡片大小全部收掉
  // （它们都会换掉当前页的数据集合或顺序），只剩这组按钮 + 视图切换。
  const selbar = el("div", "sdr-dp-selbar");
  refs.selbar = selbar;
  const selExit = el<HTMLButtonElement>("button", "sdr-dp-selicon", I.close);
  selExit.type = "button";
  selExit.title = t("dp.shell.selExit");
  selExit.setAttribute("aria-label", selExit.title);
  selExit.addEventListener("click", () => {
    exitSel();
  });
  selbar.appendChild(selExit);
  refs.selCount = el("span", "sdr-dp-selcount");
  selbar.appendChild(refs.selCount);
  refs.selAll = el<HTMLButtonElement>("button", "sdr-dp-selicon", I.select);
  refs.selAll.type = "button";
  refs.selAll.title = t("dp.sel.selectPage");
  refs.selAll.setAttribute("aria-label", refs.selAll.title);
  refs.selAll.addEventListener("click", () => {
    selAllPage();
  });
  selbar.appendChild(refs.selAll);
  // 关注（用户 2026-10-29）：只对选中的演员生效，全是场景时置灰
  refs.selFollow = el<HTMLButtonElement>(
    "button",
    "sdr-dp-selact",
    t("dp.shell.follow")
  );
  refs.selFollow.type = "button";
  refs.selFollow.title = t("dp.shell.followSelected");
  refs.selFollow.addEventListener("click", () => {
    batchFollowSelected();
  });
  selbar.appendChild(refs.selFollow);
  refs.selIgnore = el<HTMLButtonElement>(
    "button",
    "sdr-dp-selact",
    t("dp.shell.ignore")
  );
  refs.selIgnore.type = "button";
  refs.selIgnore.addEventListener("click", () => {
    batchIgnoreSelected();
  });
  selbar.appendChild(refs.selIgnore);
  bar.appendChild(selbar);

  const tools = el("div", "sdr-dp-tools");
  refs.tools = tools;
  // 删掉三个下拉前的文字标签（§13.4）：768 竖屏下「标签 470px + 搜索框 180px」
  // 再加多选按钮就会掉进收起态，删文字后余量 125px+。配套不能省：下拉的
  // 当前值本身就是标签（「发布日期 ↓」= 排序，「StashDB」= 数据源），但要补
  // aria-label/title 给读屏与 hover —— 否则删了就是信息空洞。
  const sort = document.createElement("select");
  refs.sort = sort;
  sort.title = t("dp.shell.sort");
  sort.setAttribute("aria-label", t("dp.shell.sort"));
  (
    [
      ["date-desc", t("dp.shell.sortDateDesc")],
      ["date-asc", t("dp.shell.sortDateAsc")],
      ["title", t("dp.shell.sortTitle")],
      ["hot", t("dp.shell.sortList")],
    ] as Array<[string, string]>
  ).forEach((o) => {
    const op = document.createElement("option");
    op.value = o[0];
    op.textContent = o[1];
    sort.appendChild(op);
  });
  sort.value = _dp.sort || "date-desc";
  sort.addEventListener("change", () => {
    _dp.sort = sort.value;
    _dp.page = 1;
    dpSetPrefs({ sort: _dp.sort });
    render();
  });
  tools.appendChild(refs.sort);

  const perPage = document.createElement("select");
  refs.perPage = perPage;
  perPage.title = t("dp.shell.perPage");
  perPage.setAttribute("aria-label", t("dp.shell.perPage"));
  [24, 48, 96].forEach((n) => {
    const op = document.createElement("option");
    op.value = String(n);
    // 带单位：这个 select 实测只有 31px 宽，孤零零一个「24」看不出是什么
    op.textContent = t("dp.shell.perPageOption", { n });
    perPage.appendChild(op);
  });
  perPage.value = String(toNum(dpPrefs().perPage, 24));
  perPage.addEventListener("change", () => {
    dpSetPrefs({ perPage: parseInt(perPage.value, 10) });
    _dp.page = 1;
    render();
  });
  tools.appendChild(refs.perPage);

  // 多选入口（§13.4 删掉文字标签后余 145px，这个 34px 图标按钮放得下）。
  // 位置用户 2026-10-30 定：紧跟「24 / 页」右侧 —— 两者都是「这一屏怎么展示」，
  // 而右边那颗视图切换是同一语义的延续。原先排在排序下拉之前，离得远且和
  // 排序/分页两种语义混在一起。进多选后它自己也被隐藏 —— 退出走工具栏里的 ×
  refs.selBtn = el<HTMLButtonElement>("button", "sdr-dp-selbtn", I.selToggle);
  refs.selBtn.type = "button";
  refs.selBtn.title = t("dp.shell.select");
  refs.selBtn.setAttribute("aria-label", t("dp.shell.select"));
  refs.selBtn.addEventListener("click", () => {
    enterSel();
  });
  tools.appendChild(refs.selBtn);

  const vt = el("div", "sdr-dp-viewtoggle");
  const gBtn = el<HTMLButtonElement>("button", null, I.grid),
    lBtn = el<HTMLButtonElement>("button", null, I.list);
  gBtn.type = "button";
  lBtn.type = "button";
  gBtn.title = t("dp.shell.grid");
  lBtn.title = t("dp.shell.list");
  refs.gridBtn = gBtn;
  refs.listBtn = lBtn;
  gBtn.addEventListener("click", () => {
    _dp.mode = "grid";
    dpSetPrefs({ mode: "grid" });
    render();
  });
  lBtn.addEventListener("click", () => {
    _dp.mode = "list";
    dpSetPrefs({ mode: "list" });
    render();
  });
  vt.appendChild(gBtn);
  vt.appendChild(lBtn);
  tools.appendChild(vt);

  refs.srcWrap = el("span", "sdr-dp-srcwrap");
  tools.appendChild(refs.srcWrap);

  // ── 场景卡档位滑块（用户 2026-10-28）：位于筛选行最右，只控制场景卡；
  //    演员迷你卡是另一套网格（.sdr-dp-grid.mini），不读这个变量 ──
  refs.csizeWrap = el("div", "sdr-dp-csize");
  refs.csize = document.createElement("input");
  refs.csize.type = "range";
  refs.csize.min = "0";
  refs.csize.max = "2";
  refs.csize.step = "1";
  refs.csize.className = "sdr-dp-range";
  refs.csize.value = String(_dp.csize);
  refs.csize.title = t("dp.shell.cardSize");
  refs.csize.setAttribute("aria-label", t("dp.shell.cardSize"));
  refs.csize.addEventListener("input", function () {
    // 拖动中只改 CSS 变量：auto-fill 自行调列数，零重排、即时可见
    _dp.csize = toNum(this.value, 1);
    applyCardSize();
  });
  refs.csize.addEventListener("change", () => {
    // 模块卡片数是按「首行列数 × 行数」裁剪的（trimRows），列数变了不重渲染
    // 会有模块只剩半行；松手后补一次（用户 2026-10-28）
    dpSetPrefs({ csize: _dp.csize });
    clearTimeout(_csizeT);
    _csizeT = setTimeout(() => {
      render();
    }, 180);
  });
  refs.csizeWrap.appendChild(refs.csize);
  tools.appendChild(refs.csizeWrap);

  bar.appendChild(tools);

  // 「更多筛选」按钮：仅在 .is-collapsed 下显示（点开/收起的逻辑见下方
  // syncToolbar / setToolsOpen）。放在 tools 之后，展开时 tools 用 order:3
  // 落回第二行，DOM 顺序与视觉顺序一致，键盘 Tab 不会跳序。
  refs.more = el<HTMLButtonElement>("button", "sdr-dp-more", I.filter);
  refs.more.type = "button";
  refs.more.title = t("dp.shell.more");
  refs.more.setAttribute("aria-label", t("dp.shell.more"));
  refs.more.setAttribute("aria-expanded", "false");
  refs.more.addEventListener("click", () => {
    setToolsOpen(!bar.classList.contains("is-open"));
  });
  bar.appendChild(refs.more);

  root.appendChild(bar);
  bindToolbarDismiss();
  syncSourceSelect();
  applyCardSize();
  applyBadgePrefs();
  syncToolbar();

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
      // 先定筛选行状态（可能改变工具栏高度），再按新布局重排模块
      syncToolbar();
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

export function syncSourceSelect() {
  const refs = _dp.refs;
  if (!refs.srcWrap) return;
  // 数据源下拉（§4.5：仅多源时显示；与设置弹窗同一持久化值）
  if ((_dp.boxes || []).length < 2) {
    refs.srcWrap.innerHTML = "";
    return;
  }
  const d = _dp.d.latest as { source: { name: string } } | null;
  const cur = d ? d.source.name : "";
  if (!refs.srcWrap.firstChild) {
    const sel = document.createElement("select");
    // 同 §13.4：不占文字标签，当前源名自己就是标签，补无障碍文案
    sel.title = "Source";
    sel.setAttribute("aria-label", "Source");
    sel.addEventListener("change", () => {
      dpSetPrefs({ source: sel.value });
      _dp.d = {};
      _dp.err = {};
      _dp.fetchedAt = 0;
      _dp.page = 1;
      // 角标按当前数据源统计（单源口径），切源后立即重算一次
      pollFollowed(true);
      ensureData(viewDataKeys(_dp.view));
      render();
    });
    refs.srcWrap.appendChild(sel);
    refs.srcSel = sel;
  }
  const boxSelect = refs.srcSel;
  if (boxSelect && boxSelect.options.length !== _dp.boxes.length) {
    const target = boxSelect;
    target.innerHTML = "";
    (_dp.boxes as Array<{ name: string; endpoint: string }>).forEach((b) => {
      const op = document.createElement("option");
      op.value = b.name;
      op.textContent = brandNameWith(b.endpoint, b.name);
      target.appendChild(op);
    });
  }
  if (boxSelect && cur && boxSelect.value !== cur) boxSelect.value = cur;
}

// ── 渲染机：syncChrome（页头/开关/工具栏状态）+ renderContent（按视图）──
// 场景卡档位：滑块只切 .sdr-dp-page 的 data-csize，列宽由 CSS 变量
// --sdr-card-min 接管（160/210/300；≤480 重映射 100/155/265）。
let _csizeT: ReturnType<typeof setTimeout> | undefined;
// 有场景网格（sceneGrid → .sdr-card-grid）的视图；演员迷你卡视图（performers）
// 与设置页不显示滑块。perfFilter / studioFilter 里也是 sceneGrid。
const SCENE_GRID_VIEWS: Record<string, number> = {
  overview: 1,
  follow: 1,
  latest: 1,
  trending: 1,
  preview: 1,
  studios: 1,
  perfFilter: 1,
  studioFilter: 1,
};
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
// ── 筛选行收起 / 展开（用户 2026-10-28）───────────────────────────────
// 判定不用媒体查询：控件组宽度随「数据源下拉」是否出现（多源才显示）变化，
// 写死断点会让单源用户提前收起。改用量实际内容宽：
//   单行需要 = 搜索框最小宽(180) + gap + 控件组自然宽
// 收起的 tools 是 display:none，量不到宽，故临时改成 absolute + max-content
// 量一次再还原——读写都在同一个 task 内完成，浏览器不会绘制中间态。
const TB_SEARCH_MIN = 180;
function toolsNaturalWidth() {
  const t = _dp.refs.tools;
  if (!t) return 0;
  const s = t.style;
  const old = [
    s.display,
    s.position,
    s.width,
    s.visibility,
    s.pointerEvents,
  ] as const;
  s.display = "flex";
  s.position = "absolute";
  s.width = "max-content";
  s.visibility = "hidden";
  s.pointerEvents = "none";
  const w = t.getBoundingClientRect().width;
  s.display = old[0];
  s.position = old[1];
  s.width = old[2];
  s.visibility = old[3];
  s.pointerEvents = old[4];
  return w;
}
function setToolsOpen(on: boolean): void {
  const bar = _dp.refs.bar;
  if (!bar) return;
  bar.classList.toggle("is-open", !!on);
  if (_dp.refs.more)
    _dp.refs.more.setAttribute("aria-expanded", on ? "true" : "false");
}
function syncToolbar() {
  const bar = _dp.refs.bar,
    t = _dp.refs.tools;
  if (!bar || !t || !bar.isConnected) return;
  // 多选态不算宽度：那是另一套内容（宽度更小），按常态判定会把
  // is-collapsed 留在行上，退出多选后还挂着「更多」面板
  if (_dp.sel.on) return;
  // 还没进布局（宽 0）时别判定：会把可用宽算成负数、误收起
  if (bar.clientWidth < 1) return;
  const cs = getComputedStyle(bar);
  const padX =
    (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  let gap = parseFloat(cs.columnGap);
  if (Number.isNaN(gap)) gap = 0;
  const avail = bar.clientWidth - padX;
  const need = TB_SEARCH_MIN + gap + toolsNaturalWidth();
  const collapse = need > avail + 0.5;
  if (collapse === bar.classList.contains("is-collapsed")) {
    // 展开态只在收起态下有意义：万一状态残留（宽度刚变过），这里兜一下
    if (!collapse) setToolsOpen(false);
    return;
  }
  bar.classList.toggle("is-collapsed", collapse);
  // 变宽到能放下了：顺手把面板收回，避免「已经全在行内了还挂着一个空面板」
  if (!collapse) setToolsOpen(false);
}
// 点筛选区以外任意位置收回（用户 2026-10-28）。document 上只绑一次，
// 监听里按 isConnected 取当前 bar —— 页面重挂载后不会累积监听。
let _tbDismissBound = false;
function bindToolbarDismiss() {
  if (_tbDismissBound) return;
  _tbDismissBound = true;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const bar = _dp.refs.bar;
      if (!bar?.isConnected || !bar.classList.contains("is-open")) return;
      if (bar.contains(e.target as Node)) return;
      setToolsOpen(false);
    },
    true
  );
  document.addEventListener("keydown", (e) => {
    const bar = _dp.refs.bar;
    if (e.key !== "Escape" || !bar || !bar.isConnected) return;
    if (!bar.classList.contains("is-open")) return;
    setToolsOpen(false);
  });
  // Esc 退出多选（§8）；入库进行中不响应，否则用户会以为任务被取消了
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !_dp.sel.on || _dp.sel.busy) return;
    exitSel();
  });
}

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
  if (refs.gridBtn && refs.listBtn) {
    refs.gridBtn.classList.toggle("on", _dp.mode !== "list");
    refs.listBtn.classList.toggle("on", _dp.mode === "list");
  }
  // 档位滑块只对「有场景网格 + 网格模式」的视图可见（列表模式无卡片可缩放）
  if (refs.csizeWrap) {
    const showSize = _dp.mode !== "list" && !!SCENE_GRID_VIEWS[_dp.view];
    refs.csizeWrap.style.display = showSize ? "" : "none";
  }
  // 管理页有自己的搜索行（§7.1），全局筛选栏在这里只会误导 —— 它过滤的是
  // 发现页的 _dp.q，对已忽略记录无效。整行收掉，别让用户在里面白搜。
  if (refs.bar) {
    refs.bar.style.display = _dp.view === "ignored" ? "none" : "";
    // 多选态：同一行原地变身（§13.3）。选择模式里没有「收进更多」的概念，
    // 一律摊平，否则窄屏会连多选按钮组一起收进面板
    refs.bar.classList.toggle("is-selecting", !!_dp.sel.on);
    if (_dp.sel.on) {
      refs.bar.classList.remove("is-collapsed");
      setToolsOpen(false);
      syncSelBar();
    }
  }
  // 控件组的显隐（滑块/数据源）会改宽度 → 重新判定筛选行要不要收起
  syncToolbar();
}

function renderContent() {
  const c = _dp.refs.content;
  if (!c) return;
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
