import { callBoxSceneList } from "../api/tpdb";
import type { BoxScene } from "../api/tpdb-map";
import { getStashBoxes } from "../config/boxes";
import { getPluginSettings } from "../config/settings";
import { localDateStr } from "../lib/dates";
import { createRateLimiter } from "../lib/http";
import { dpIgnore } from "./ignore";

/**
 * The follow badge: one lightweight check when Stash opens.
 *
 * It is throttled to one run per six hours across sessions (`poll.v1`), queries
 * only the followed performers (`follow.v1`, one query per endpoint), counts
 * unread new scenes with the same performer × scene semantics as the discover
 * page, then writes the badge cache (`unread.v1`) and fires `sdr:unread-changed`.
 *
 * The discover page's full pipeline stays the source of truth; opening it
 * re-syncs the badge at no extra cost. The poll deliberately skips the heavy
 * ownership scan — the page corrects the number on its next open.
 */

const DP_FOLLOW_KEY = "SDR:dp:follow.v1";
const DP_READ_KEY = "SDR:dp:read.v1";
const DP_POLL_KEY = "SDR:dp:poll.v1";
const DP_UNREAD_KEY = "SDR:dp:unread.v1";
const DP_NOTIFY_KEY = "SDR:dp:notify";
const DP_PREFS_KEY = "SDR:dp:prefs";
const DP_DISCOVER_KEY = "SDR:discoverOn";
const DP_POLL_MIN_MS = 6 * 3600 * 1000;

export const UNREAD_CHANGED_EVENT = "sdr:unread-changed";

interface FollowEntry {
  endpoint?: string;
  stashId?: string;
}

interface FollowList {
  performers?: Record<string, FollowEntry>;
}

interface Prefs {
  recentDays?: unknown;
  source?: unknown;
  notifyPreviewScenes?: unknown;
  skipPreviewNotify?: unknown;
}

interface LocalSnapshot {
  owned: Record<string, unknown>;
  linked: Record<string, true>;
}

export interface PollOptions {
  /** The open performer's name, used by the id-resolution fallback. */
  nameHint?: string;
  /** Called when a performer was matched by name rather than by id. */
  onNameMatch?: (endpoint: string) => void;
}

/** The last written badge count; 0 when there is none or it is unreadable. */
export function dpCachedUnread(): number {
  try {
    const stored = JSON.parse(
      localStorage.getItem(DP_UNREAD_KEY) || "null"
    ) as { n?: number } | null;
    return stored && typeof stored.n === "number" ? stored.n : 0;
  } catch {
    return 0;
  }
}

/**
 * The discover page's local snapshot: what the library owns and which
 * performers are linked to this source.
 *
 * The discover page writes it to `local.v1` whenever it opens, so reading it
 * here is much cheaper than scanning the library. A missing snapshot returns
 * null and no filtering is applied — over-counting is better than a badge
 * pinned to zero because the page has not been opened yet.
 */
function pollLocalSnap(endpoint: string): LocalSnapshot | null {
  try {
    const host = new URL(endpoint).host;
    const raw = localStorage.getItem(`SDR:dp:${host}:local.v1`);
    if (!raw) return null;
    const stored = JSON.parse(raw) as {
      ownedKeys?: Record<string, unknown>;
      linked?: Array<{ stashId?: string }>;
    } | null;
    if (!stored?.ownedKeys || typeof stored.ownedKeys !== "object") return null;

    const linked: Record<string, true> = {};
    for (const performer of stored.linked ?? []) {
      if (performer?.stashId) linked[String(performer.stashId)] = true;
    }
    return { owned: stored.ownedKeys, linked };
  } catch {
    return null;
  }
}

export function dpWriteUnread(count: number): void {
  try {
    localStorage.setItem(
      DP_UNREAD_KEY,
      JSON.stringify({ n: count, at: Date.now() })
    );
  } catch {
    // No storage: the badge just does not persist.
  }
  try {
    window.dispatchEvent(
      new CustomEvent(UNREAD_CHANGED_EVENT, { detail: count })
    );
  } catch {
    // Best effort; the value is already written.
  }
}

/** Whether notifications are muted in the discover page's settings. */
export function notifyMuted(): boolean {
  try {
    return localStorage.getItem(DP_NOTIFY_KEY) === "0";
  } catch {
    return false;
  }
}

function discoverCachedOn(): boolean {
  try {
    return localStorage.getItem(DP_DISCOVER_KEY) !== "0";
  } catch {
    return true;
  }
}

const boxRateLimiter = createRateLimiter(3, 300);

/**
 * Runs the check. Returns the badge count; the throttle makes most calls read
 * the cached value and return immediately.
 */
export async function dpPollFollowed(
  force = false,
  options: PollOptions = {}
): Promise<number> {
  let proceed = false;
  try {
    if (!discoverCachedOn()) return 0;
    if (notifyMuted()) return 0; // muted: no poll, no badge
    let last = 0;
    try {
      const stored = JSON.parse(
        localStorage.getItem(DP_POLL_KEY) || "null"
      ) as { lastAt?: number } | null;
      last = stored?.lastAt || 0;
    } catch {
      // A corrupt marker means "never run"; the throttle is not a contract.
    }
    proceed = force || !last || Date.now() - last >= DP_POLL_MIN_MS;
  } catch {
    // Storage unavailable: fall through to the cached value.
  }
  if (!proceed) return dpCachedUnread();

  let follow: FollowList = {};
  try {
    follow = (JSON.parse(localStorage.getItem(DP_FOLLOW_KEY) || "{}") ??
      {}) as FollowList;
  } catch {
    // Treat an unreadable follow list as empty.
  }
  const list = follow.performers ?? {};
  const ids = Object.keys(list);

  const stamp = (count: number): number => {
    try {
      localStorage.setItem(DP_POLL_KEY, JSON.stringify({ lastAt: Date.now() }));
    } catch {
      // The throttle is an optimisation.
    }
    dpWriteUnread(count);
    return count;
  };

  if (ids.length === 0) return stamp(0);

  let prefs: Prefs = {};
  try {
    prefs = (JSON.parse(localStorage.getItem(DP_PREFS_KEY) || "null") ??
      {}) as Prefs;
  } catch {
    // Defaults below.
  }

  // "Count previews too" defaults to off. The old key is read as well: the
  // discover page migrates it on mount, but this can run before that.
  const prevNotify =
    prefs.notifyPreviewScenes === true ||
    (prefs.notifyPreviewScenes === undefined &&
      prefs.skipPreviewNotify === false);
  const skipPrev = !prevNotify;
  const pollToday = localDateStr(new Date());

  // A source dense in previews fills the first 100 slots with future scenes, so
  // the released part cannot reach 100 and the badge reads low. Pages are only
  // fetched while the first one came back full, and only until 100 usable rows.
  const POLL_PER_PAGE = 100;
  const POLL_MAX_PAGES = 3;

  async function pollCollectScenes(
    box: Parameters<typeof callBoxSceneList>[0],
    input: Record<string, unknown>
  ): Promise<BoxScene[]> {
    const all: BoxScene[] = [];
    let page = 1;

    for (;;) {
      const query: Record<string, unknown> = {
        page,
        per_page: POLL_PER_PAGE,
        ...input,
      };
      const pageResult = await callBoxSceneList(box, query, undefined, options);
      const scenes = pageResult?.scenes ?? [];
      all.push(...scenes);

      let usable = 0;
      for (const scene of scenes) {
        if (skipPrev && scene.release_date && scene.release_date > pollToday) {
          continue;
        }
        usable++;
      }

      if (
        scenes.length >= POLL_PER_PAGE &&
        usable < POLL_PER_PAGE &&
        page < POLL_MAX_PAGES
      ) {
        page++;
        continue;
      }
      return all;
    }
  }

  try {
    const [boxes, settings] = await Promise.all([
      getStashBoxes(),
      getPluginSettings(),
    ]);

    // The badge belongs to the discover page: its window comes from that page's
    // prefs, matching its follow list. The performer tab's longer window is
    // driven by the plugin setting and is unrelated to this number.
    let recentDays = Number.parseInt(String(prefs.recentDays), 10);
    if (Number.isNaN(recentDays) || recentDays < 0) recentDays = 30;
    const cutoff =
      recentDays > 0
        ? localDateStr(new Date(Date.now() - recentDays * 86_400_000))
        : null;

    // The follow page is single-source (the active source), so the badge counts
    // that source only — otherwise it shows unread while the page says "no new
    // scenes".
    let wanted = String(prefs.source || "");
    if (!wanted) wanted = String(settings.preferredBox || "");
    wanted = wanted.toLowerCase();

    const byEndpoint: Record<string, string[]> = {};
    for (const key of ids) {
      const entry = list[key] ?? {};
      const endpoint = String(entry.endpoint || "").toLowerCase();
      if (!endpoint) continue;

      const bucket = byEndpoint[endpoint];
      if (bucket) bucket.push(String(entry.stashId || key));
      else byEndpoint[endpoint] = [String(entry.stashId || key)];
    }

    const boxByEndpoint: Record<string, (typeof boxes)[number]> = {};
    for (const box of boxes) {
      if (
        wanted &&
        String(box.name).toLowerCase() !== wanted &&
        String(box.endpoint).toLowerCase() !== wanted
      ) {
        continue;
      }
      boxByEndpoint[String(box.endpoint).toLowerCase()] = box;
    }
    if (Object.keys(boxByEndpoint).length === 0) {
      for (const box of boxes) {
        boxByEndpoint[String(box.endpoint).toLowerCase()] = box;
      }
    }

    const results = await Promise.all(
      Object.keys(byEndpoint).map(async (endpoint) => {
        const box = boxByEndpoint[endpoint];
        const endpointIds = byEndpoint[endpoint];
        if (!box || !endpointIds) return null;
        try {
          const scenes = await boxRateLimiter.submit(() => {
            const input: Record<string, unknown> = {
              performers: {
                value: endpointIds,
                modifier: "INCLUDES",
              },
              sort: "DATE",
              direction: "DESC",
            };
            // 0 = unlimited: no date filter.
            if (cutoff) {
              input.date = { value: cutoff, modifier: "GREATER_THAN" };
            }
            return pollCollectScenes(box, input);
          });
          return { endpoint, ids: endpointIds, scenes: scenes || [] };
        } catch {
          // A failed box keeps its cached count for the next round.
          return null;
        }
      })
    );

    let marks: Record<string, unknown> = {};
    try {
      const stored = JSON.parse(
        localStorage.getItem(DP_READ_KEY) || "null"
      ) as { marks?: Record<string, unknown> } | null;
      marks = stored?.marks ?? {};
    } catch {
      // No read marks: nothing is filtered.
    }

    // Ignores count here too: hidden on the page but still in the badge is the
    // classic "ignored but still notified".
    let ignoredScenes: Record<string, unknown> = {};
    let ignoredPerformers: Record<string, unknown> = {};
    try {
      ignoredScenes = dpIgnore.scenes();
      ignoredPerformers = dpIgnore.performers();
    } catch {
      // An unreadable ignore store must not stop the badge.
    }

    let count = 0;
    for (const result of results) {
      if (!result) continue;
      const followedIds: Record<string, true> = {};
      for (const id of result.ids) followedIds[String(id)] = true;
      const snapshot = pollLocalSnap(result.endpoint);

      for (const scene of result.scenes ?? []) {
        if (skipPrev && scene.release_date && scene.release_date > pollToday) {
          continue;
        }
        const sceneKey = `${result.endpoint}:${String(scene.id || "").toLowerCase()}`;
        if (ignoredScenes[sceneKey]) continue;
        if (marks[sceneKey]) continue;

        // The follow page drops scenes the library already owns, by stash id
        // and by code. Without the same rule the badge shows 2 while the page
        // is empty.
        if (snapshot) {
          if (snapshot.owned[sceneKey]) continue;
          if (
            scene.code &&
            snapshot.owned[`code:${String(scene.code).trim().toLowerCase()}`]
          ) {
            continue;
          }
        }

        for (const entry of scene.performers ?? []) {
          const id = entry?.performer?.id;
          if (!id || !followedIds[String(id)]) continue;
          // And the performer must be linked to this source, or the page's
          // group for them does not exist at all.
          if (snapshot && !snapshot.linked[String(id)]) continue;
          if (
            ignoredPerformers[`${result.endpoint}:${String(id).toLowerCase()}`]
          ) {
            continue;
          }
          count++;
        }
      }
    }

    return stamp(count);
  } catch (error) {
    console.warn("[SDR] follow poll failed:", error);
    return dpCachedUnread();
  }
}
