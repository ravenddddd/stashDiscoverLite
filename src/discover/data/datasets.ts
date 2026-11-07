/**
 * The four datasets the page shows, and how each one is cached.
 *
 * Every entry point answers the same way: a fresh cache hit is used directly, a
 * stale one is shown while a refresh runs in the background, and a miss goes to
 * the source. Anything the page must supply — the boxes, the settings, the
 * local library queries, the ignore records — arrives through `configureDatasets`,
 * so this module knows neither the SDR bridge nor the page state.
 */
import { capPerStudio, dpPrefs, dpRecentDays, toNum } from "../state";
import {
  type BoxItem,
  fetchNewScenesForPerformers,
  fetchStudioScenes,
  fetchTrendingPerformers,
  fetchTrendingScenes,
  shapeBoxItem,
  type TrendingPerformer,
} from "./box";
import {
  cacheRead,
  cacheReadStale,
  type CacheEntry,
  cacheWrite,
  TRENDING_PERF_CACHE_TTL_MS,
} from "./cache";
import { filterPipeline } from "./pipeline";
import {
  type BoxLike,
  type LinkedPerformer,
  type LocalStudio,
  localMemosDirty,
  markLocalMemosFresh,
  resolveSource,
  type Source,
} from "./source";
import { LS_PREFIX } from "../state";

export interface DatasetDeps {
  getStashBoxes(): Promise<BoxLike[]>;
  getPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string | null;
  previewCutoffDate(days: number): string | null;
  ignore(): {
    scenes(): Record<string, unknown>;
    performers(): Record<string, unknown>;
  } | null;
  loadLinked(endpoint: string): Promise<LinkedPerformer[]>;
  loadOwned(): Promise<Record<string, true>>;
  loadStudios(endpoint: string): Promise<LocalStudio[]>;
}

let deps: DatasetDeps | null = null;

export function configureDatasets(next: DatasetDeps | null): void {
  deps = next;
}

function requireDeps(): DatasetDeps {
  if (!deps) throw new Error("datasets are not configured");
  return deps;
}

/** A scene as stash-box returns it, before `shapeBoxItem` wraps it. */
export interface SceneRecord {
  id?: string | number;
  code?: string | null;
  release_date?: string | null;
  studio?: { id?: string | number; name?: string | null } | null;
  performers?: Array<{ performer?: { id?: string | number } | null } | null>;
}

/** The resolved source and the windows every dataset is fetched with. */
interface DiscoverBase {
  boxes: BoxLike[];
  yml: Record<string, unknown>;
  source: Source;
  since: string | null;
  previewCutoff: string | null;
  recentDays: number;
  previewDays: number;
}

/** What a caller may pass to any dataset entry point. */
export interface DatasetOptions {
  force?: boolean;
  noStale?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  perPage?: number;
}

/** The local library snapshot, cached apart from the scene cache. */
interface LocalSnapshot {
  linked: LinkedPerformer[];
  ownedKeys: Record<string, true>;
}

/** The shapes the four entry points answer with. */
export interface DiscoverResult {
  source: Source;
  boxes: BoxLike[];
  since: string | null;
  previewCutoff: string | null;
  recentDays: number;
  previewDays: number;
  fetchedAt?: number;
  fromCache: string;
  linkedCount: number;
  cacheTrim: { kept: number; seen: number } | null;
  linked: LinkedPerformer[];
  latest: unknown[];
  preview: unknown[];
  actorsWithNew: unknown[];
}

export interface TrendingResult {
  source: Source;
  fetchedAt?: number;
  fromCache: string;
  items: Array<BoxItem<SceneRecord>>;
  cacheTrim: { kept: number; seen: number } | null;
}

export interface StudioGroup {
  studio: {
    name?: string | null;
    stashId: string;
    localId?: string;
    image?: string | null;
  };
  items: Array<BoxItem<SceneRecord>>;
  newest: string;
}

export interface StudioResult {
  source: Source;
  fetchedAt?: number;
  fromCache: string;
  studioCount: number;
  items: Array<BoxItem<SceneRecord>>;
  groups: StudioGroup[];
  cacheTrim: { kept: number; seen: number } | null;
}

export interface TrendingPerformersView {
  source: Source;
  fromCache: string;
  performers: TrendingPerformer[];
  degraded?: boolean;
}

/** A cache entry or a just-fetched page set, as the builders read it. */
interface BuildEntry extends CacheEntry {
  linked?: LinkedPerformer[];
  ownedKeys?: Record<string, true>;
  studios?: LocalStudio[];
}

// ── 聚合入口（P3/P4 消费；暴露到 SDR.dp 供控制台验证）────────────────────
// resolveBase(): 源 + 窗口参数（yml recentDays/previewDays）
export function resolveBase(): Promise<DiscoverBase> {
  return Promise.all([
    requireDeps().getStashBoxes(),
    requireDeps().getPluginSettings(),
  ]).then((r) => {
    const boxes = (r[0] || []).filter((b) => b?.endpoint);
    const yml = r[1] || {};
    const src = resolveSource(boxes, yml);
    if (!src) throw { sdrKind: "no-box", message: "no stash-box configured" };
    const recentDays = dpRecentDays();
    const since =
      recentDays > 0 ? requireDeps().recentCutoffDate(recentDays) : null;
    const previewDays = toNum(yml.previewDays, 7);
    const previewCutoff = requireDeps().previewCutoffDate(previewDays);
    return {
      boxes: boxes,
      yml: yml,
      source: src,
      since: since,
      previewCutoff: previewCutoff,
      recentDays: recentDays,
      previewDays: previewDays,
    };
  });
}

// linked + ownedKeys 不随场景缓存轮转：单独 key、无 TTL（本地查询，便宜且稳定）。
// 读路径：缓存命中 → 否则会话 memo → 否则现场查。
function cacheWriteLinkedOwned(
  host: string,
  linked: LinkedPerformer[],
  ownedKeys: Record<string, true>
): void {
  try {
    localStorage.setItem(
      LS_PREFIX + host + ":local.v1",
      JSON.stringify({
        fetchedAt: Date.now(),
        linked: linked,
        ownedKeys: ownedKeys,
      })
    );
  } catch (_) {}
}

function loadLinkedOwned(
  host: string,
  endpoint: string
): Promise<LocalSnapshot> {
  if (!localMemosDirty()) {
    try {
      const raw = localStorage.getItem(LS_PREFIX + host + ":local.v1");
      if (raw) {
        const e = JSON.parse(raw) as {
          fetchedAt?: number;
          linked?: LinkedPerformer[];
          ownedKeys?: Record<string, true>;
        } | null;
        // 10 分钟 TTL：这份快照原先「无 TTL」，入库只改数据库不改它，于是
        // 关掉页面再回来，已入库的片还挂在最新里（得等缓存整体过期）。
        // 本地查询本身很便宜，过期重算的成本可以忽略。
        const fresh = e && Date.now() - (e.fetchedAt || 0) < 10 * 60 * 1000;
        if (
          e &&
          fresh &&
          Array.isArray(e.linked) &&
          e.ownedKeys &&
          typeof e.ownedKeys === "object"
        ) {
          return Promise.resolve({ linked: e.linked, ownedKeys: e.ownedKeys });
        }
      }
    } catch (_) {}
  }
  return Promise.all([
    requireDeps().loadLinked(endpoint),
    requireDeps().loadOwned(),
  ]).then((r) => {
    cacheWriteLinkedOwned(host, r[0], r[1]);
    markLocalMemosFresh();
    return { linked: r[0], ownedKeys: r[1] };
  });
}

// 演员侧全量：SWR（stale 先出 + 后台刷新）→ 12h fresh 命中直接用
export function getDiscoverData(
  opts: DatasetOptions = {}
): Promise<DiscoverResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    if (!opts.force) {
      const fresh = cacheRead(host, "newScenes", base.since);
      if (fresh) {
        const freshEntry = fresh;
        return loadLinkedOwned(host, base.source.endpoint).then((lo) =>
          buildResult(
            base,
            {
              scenes: freshEntry.scenes,
              totalSeen: freshEntry.totalSeen,
              fetchedAt: freshEntry.fetchedAt,
              linked: lo.linked,
              ownedKeys: lo.ownedKeys,
            },
            "fresh"
          )
        );
      }
    }
    // SWR：陈旧缓存立刻出，后台静默刷新（不等待）
    if (!opts.force && !opts.noStale) {
      const stale = cacheReadStale(host, "newScenes");
      if (stale) {
        const staleEntry = stale;
        refreshDiscover(base, opts);
        return loadLinkedOwned(host, base.source.endpoint).then((lo) =>
          buildResult(
            base,
            {
              scenes: staleEntry.scenes,
              totalSeen: staleEntry.totalSeen,
              fetchedAt: staleEntry.fetchedAt,
              linked: lo.linked,
              ownedKeys: lo.ownedKeys,
            },
            "stale"
          )
        );
      }
    }
    return refreshDiscover(base, opts);
  });
}

// 缓存被裁（预算递减 / 4000 上限）时，读到的条数少于写入时的条数。
// 用户看到的会是「最新只到某天」而毫无提示 —— 所以计数旁要挂一句。
// 老条目没有 totalSeen → 当作完整（不升 fmt 的代价，只需接受这一种模糊）。
function cacheTrimOf(
  entry: BuildEntry | null | undefined
): { kept: number; seen: number } | null {
  const seen = entry?.totalSeen;
  const entryScenes = entry?.scenes;
  const kept = Array.isArray(entryScenes) ? entryScenes.length : 0;
  if (typeof seen !== "number" || seen <= kept) return null;
  return { kept: kept, seen: seen };
}

function buildResult(
  base: DiscoverBase,
  entry: BuildEntry,
  fromCache: string
): DiscoverResult {
  const linked = entry.linked || [];
  const filtered = filterPipeline({
    scenes: entry.scenes || [],
    box: base.source,
    ownedKeys: entry.ownedKeys || {},
    linked: linked,
    ignore: requireDeps().ignore(),
  });
  return {
    source: base.source,
    boxes: base.boxes,
    since: base.since,
    previewCutoff: base.previewCutoff,
    recentDays: base.recentDays,
    previewDays: base.previewDays,
    fetchedAt: entry.fetchedAt,
    fromCache: fromCache,
    linkedCount: linked.length,
    cacheTrim: fromCache === "network" ? null : cacheTrimOf(entry),
    // linked 一并暴露：发现演员"共同出演"排除在库演员（§3.5）、关注视图
    // 头像渲染、场景卡 popover 的本地演员映射（§8.1）都依赖完整列表。
    linked: linked,
    latest: filtered.latest,
    preview: filtered.preview,
    actorsWithNew: filtered.actorsWithNew,
  };
}

function refreshDiscover(
  base: DiscoverBase,
  opts: DatasetOptions
): Promise<DiscoverResult> {
  const host = base.source.host;
  const box = {
    name: base.source.name,
    endpoint: base.source.endpoint,
    apiKey: base.source.apiKey,
    host: host,
  };
  // 先取库内演员（分批查询的输入依赖它），再并行取 owned keys + box 场景
  return requireDeps()
    .loadLinked(base.source.endpoint)
    .then((linked) => {
      let ids = linked.map((p) => p.stashId);
      // 忽略演员（§6.1 主生效点）：直接从查询输入里摘掉 —— 真不查、省流量。
      // 缓存路径由 filterPipeline 的「库内演员全部被忽略才跳过」兜底（§6.2）
      try {
        const ignoreStore = requireDeps().ignore();
        if (ignoreStore) {
          const ig = ignoreStore.performers();
          const ep = String(base.source.endpoint).toLowerCase() + ":";
          ids = ids.filter((id) => !ig[ep + String(id).toLowerCase()]);
        }
      } catch (_) {}
      return Promise.all([
        requireDeps().loadOwned(),
        fetchNewScenesForPerformers(
          box,
          ids,
          base.since,
          opts.onProgress ?? undefined
        ),
      ]).then((r) => {
        const ownedKeys = r[0];
        const scenes = r[1];
        if (scenes == null)
          throw { sdrKind: "box", message: "partial fetch failure" };
        cacheWrite(
          host,
          "newScenes",
          base.since,
          scenes as Array<Record<string, unknown> | null>
        );
        cacheWriteLinkedOwned(host, linked, ownedKeys);
        return buildResult(
          base,
          {
            sinceIsoDate: base.since,
            fetchedAt: Date.now(),
            scenes: scenes as Array<Record<string, unknown> | null>,
            linked: linked,
            ownedKeys: ownedKeys,
          },
          "network"
        );
      });
    });
}

// §5 热门榜（TRENDING 原样 + 库内演员角标标记）
export function getTrendingData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    if (!opts.force) {
      const fresh = cacheRead(host, "trending", null);
      if (fresh) return buildTrending(base, fresh, "fresh");
    }
    const box = {
      name: base.source.name,
      endpoint: base.source.endpoint,
      apiKey: base.source.apiKey,
      host: host,
    };
    return fetchTrendingScenes(box).then((scenes) => {
      if (scenes == null)
        throw { sdrKind: "box", message: "trending fetch failed" };
      cacheWrite(
        host,
        "trending",
        null,
        scenes as Array<Record<string, unknown> | null>
      );
      return buildTrending(
        base,
        {
          fetchedAt: Date.now(),
          scenes: scenes as Array<Record<string, unknown> | null>,
        },
        "network"
      );
    });
  });
}

function buildTrending(
  base: DiscoverBase,
  entry: BuildEntry,
  fromCache: string
): Promise<TrendingResult> {
  const box = {
    name: base.source.name,
    endpoint: base.source.endpoint,
    apiKey: base.source.apiKey,
    host: base.source.host,
  };
  const linkedSet: Record<string, true> = {};
  const linkedPromise = requireDeps().loadLinked(base.source.endpoint);
  return linkedPromise.then((linked) => {
    linked.forEach((p) => {
      linkedSet[p.stashId] = true;
    });
    const items = ((entry.scenes || []) as unknown as SceneRecord[]).map(
      (sc) => {
        const item = shapeBoxItem<SceneRecord>(box, sc);
        let hasLocal = false;
        const perfs = sc.performers || [];
        for (const perf of perfs) {
          const pf = perf?.performer;
          if (pf && linkedSet[String(pf.id)]) {
            hasLocal = true;
            break;
          }
        }
        item.hasLocalPerformer = hasLocal; // §5 角标标记
        return item;
      }
    );
    return {
      source: base.source,
      fetchedAt: entry.fetchedAt,
      fromCache: fromCache,
      items: items,
      cacheTrim: fromCache === "network" ? null : cacheTrimOf(entry),
    };
  });
}

// §4.6 工作室管线
export function getStudioData(
  opts: DatasetOptions = {}
): Promise<StudioResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    if (!opts.force) {
      const fresh = cacheRead(host, "studios", base.since);
      if (fresh) return buildStudio(base, fresh, "fresh");
    }
    const box = {
      name: base.source.name,
      endpoint: base.source.endpoint,
      apiKey: base.source.apiKey,
      host: host,
    };
    return Promise.all([
      requireDeps().loadStudios(base.source.endpoint),
      requireDeps().loadOwned(),
    ]).then((r) => {
      const studios = r[0];
      const ownedKeys = r[1];
      if (!studios.length) {
        const emptyEntry = {
          sinceIsoDate: base.since,
          fetchedAt: Date.now(),
          scenes: [],
        };
        cacheWrite(host, "studios", base.since, []);
        return buildStudio(base, emptyEntry, "network");
      }
      const ids = studios.map((s) => s.stashId);
      return fetchStudioScenes(box, ids, base.since).then((scenes) => {
        if (scenes == null)
          throw { sdrKind: "box", message: "studio fetch failed" };
        cacheWrite(
          host,
          "studios",
          base.since,
          scenes as Array<Record<string, unknown> | null>
        );
        return buildStudio(
          base,
          {
            sinceIsoDate: base.since,
            fetchedAt: Date.now(),
            scenes: scenes as Array<Record<string, unknown> | null>,
            ownedKeys: ownedKeys,
            studios: studios,
          },
          "network"
        );
      });
    });
  });
}

function buildStudio(
  base: DiscoverBase,
  entry: BuildEntry,
  fromCache: string
): Promise<StudioResult> {
  const box = {
    name: base.source.name,
    endpoint: base.source.endpoint,
    apiKey: base.source.apiKey,
    host: base.source.host,
  };
  const studioByStashId: Record<string, LocalStudio> = {};
  return Promise.all([
    requireDeps().loadStudios(base.source.endpoint),
    requireDeps().loadOwned(),
  ]).then((r) => {
    const studios = r[0];
    const ownedKeys = r[1] || entry.ownedKeys || {};
    // stash_id 大小写两端不保证一致（stash_ids 端点数据 vs 场景 studio.id），
    // 键统一小写防止 localId/image 丢失
    studios.forEach((s) => {
      studioByStashId[String(s.stashId).toLowerCase()] = s;
    });
    const seenCode: Record<string, true> = {},
      items: Array<BoxItem<SceneRecord>> = [],
      byStudio: Record<
        string,
        {
          studio: {
            name?: string | null;
            stashId: string;
            localId?: string;
            image?: string | null;
          };
          items: Array<BoxItem<SceneRecord>>;
          newest: string;
        }
      > = {};
    ((entry.scenes || []) as unknown as SceneRecord[]).forEach((sc) => {
      if (!sc?.studio) return;
      const epKey =
        box.endpoint.toLowerCase() + ":" + String(sc.id).toLowerCase();
      if (ownedKeys[epKey]) return;
      if (sc.code) {
        const ck = "code:" + String(sc.code).trim().toLowerCase();
        if (ownedKeys[ck] || seenCode[ck]) return;
        seenCode[ck] = true;
      }
      const item = shapeBoxItem<SceneRecord>(box, sc);
      items.push(item);
      const stId = String(sc.studio.id);
      let g = byStudio[stId];
      if (!g) {
        g = {
          studio: studioByStashId[stId.toLowerCase()] || {
            name: sc.studio.name,
            stashId: stId,
          },
          items: [],
          newest: "",
        };
        byStudio[stId] = g;
      }
      g.items.push(item);
      if (sc.release_date && sc.release_date > g.newest)
        g.newest = sc.release_date;
    });
    items.sort((a, b) =>
      String(b.scene.release_date || "").localeCompare(
        String(a.scene.release_date || "")
      )
    );
    const groups: StudioGroup[] = [];
    Object.keys(byStudio).forEach((k) => {
      const g = byStudio[k];
      if (!g) return;
      g.items.sort((a, b) =>
        String(b.scene.release_date || "").localeCompare(
          String(a.scene.release_date || "")
        )
      );
      groups.push(g);
    });
    groups.sort((a, b) => {
      if (b.items.length !== a.items.length)
        return b.items.length - a.items.length;
      return String(b.newest).localeCompare(String(a.newest));
    });
    // §4.6 每工作室上限 2（总览模块 + 钻取均保留；分组计数不受限）
    const n: Record<string, number> = {};
    const capped = items.filter((it) => {
      const stId2 = it.scene.studio ? String(it.scene.studio.id) : "";
      if (!stId2) return true;
      if ((n[stId2] || 0) >= capPerStudio()) return false;
      n[stId2] = (n[stId2] || 0) + 1;
      return true;
    });
    return {
      source: base.source,
      fetchedAt: entry.fetchedAt,
      fromCache: fromCache,
      studioCount: studios.length,
      items: capped,
      groups: groups,
      cacheTrim: fromCache === "network" ? null : cacheTrimOf(entry),
    };
  });
}

// 发现演员·热门演员榜（§3.5 子源 2；共同出演子源在 P4 由 latest 数据派生）
export function getTrendingPerformers(
  opts: DatasetOptions = {}
): Promise<TrendingPerformersView> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    const prefs = dpPrefs();
    const genders =
      Array.isArray(prefs.genderFilter) && prefs.genderFilter.length
        ? (prefs.genderFilter as string[])
        : ["FEMALE", "TRANSGENDER_FEMALE"];
    if (!opts.force) {
      try {
        const raw = localStorage.getItem(LS_PREFIX + host + ":trendingPerf.v1");
        if (raw) {
          const e = JSON.parse(raw) as {
            fetchedAt?: number;
            performers?: TrendingPerformer[];
            degraded?: boolean;
          } | null;
          if (
            e &&
            Date.now() - (e.fetchedAt || 0) < TRENDING_PERF_CACHE_TTL_MS &&
            Array.isArray(e.performers)
          ) {
            return {
              source: base.source,
              fromCache: "fresh",
              performers: e.performers,
              degraded: e.degraded,
            };
          }
        }
      } catch (_) {}
    }
    const box = {
      name: base.source.name,
      endpoint: base.source.endpoint,
      apiKey: base.source.apiKey,
      host: host,
    };
    return fetchTrendingPerformers(box, opts.perPage || 24, genders).then(
      (r) => {
        try {
          localStorage.setItem(
            LS_PREFIX + host + ":trendingPerf.v1",
            JSON.stringify({
              fetchedAt: Date.now(),
              performers: r.performers,
              degraded: r.degraded,
            })
          );
        } catch (_) {}
        return {
          source: base.source,
          fromCache: "network",
          performers: r.performers,
          degraded: r.degraded,
        };
      }
    );
  });
}
