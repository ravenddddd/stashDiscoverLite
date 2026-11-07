/**
 * When the sync runs.
 *
 * The queue is driven by the browser: a pass only happens while a Stash page
 * is open, because the box requests are made from there (the crawl uses the
 * page's rate limiter and 429 handling). That makes "background" a scheduling
 * question rather than a daemon one:
 *
 * - `syncOnOpen`: a plugin page opening is a request for fresh data, so it
 *   runs a pass — rate-limited, because navigating between pages is not.
 * - `syncIntervalMinutes`: while any Stash page is open, a pass every N
 *   minutes; 0 turns it off.
 * - `syncIdleOnly`: a hidden tab does not crawl — the reader is not looking at
 *   it and the source should not pay for an idle background.
 *
 * Every trigger goes through `syncOnce`, which never runs two passes at once:
 * a due interval that fires during a slow pass is dropped, not queued.
 */
import { getPluginSettings } from "@/config/settings";
import { runCatalogSync } from "./catalog-sync";

/** How often the scheduler checks whether a pass is due. */
const CHECK_MS = 60_000;
/** The most a single pass may crawl, when the setting says nothing. */
const DEFAULT_PAGES = 20;
const MAX_PAGES = 200;
/** Opening a page twice in a row is navigation, not a request to refetch. */
const OPEN_COOLDOWN_MS = 10 * 60 * 1000;

let running = false;
let lastRunAt = 0;
let lastOpenAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;

interface ScheduleSettings {
  onOpen: boolean;
  intervalMinutes: number;
  idleOnly: boolean;
  pagesPerPass: number;
}

function toNumber(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "true" || text === "1") return true;
    if (text === "false" || text === "0" || text === "") return false;
  }
  return fallback;
}

async function readSettings(): Promise<ScheduleSettings> {
  const settings = await getPluginSettings();
  return {
    onOpen: toBool(settings.syncOnOpen, true),
    intervalMinutes: Math.max(0, toNumber(settings.syncIntervalMinutes, 0)),
    idleOnly: toBool(settings.syncIdleOnly, true),
    pagesPerPass: Math.min(
      MAX_PAGES,
      Math.max(1, toNumber(settings.syncPagesPerPass, DEFAULT_PAGES))
    ),
  };
}

/** Run one bounded pass unless one is already running. */
export async function syncOnce(reason: string): Promise<void> {
  if (running) return;
  running = true;
  try {
    const { pagesPerPass } = await readSettings();
    console.info(`[SDR] sync pass (${reason}), up to ${pagesPerPass} pages`);
    await runCatalogSync({ maxPages: pagesPerPass });
    lastRunAt = Date.now();
  } catch (error) {
    // A failed pass is the queue's business (each target reports its own
    // error); the scheduler only has to stay alive.
    console.warn("[SDR] sync pass failed:", error);
  } finally {
    running = false;
  }
}

/** A plugin page opened: refresh, unless this is just navigation. */
export function syncOnPageOpen(): void {
  const now = Date.now();
  if (now - lastOpenAt < OPEN_COOLDOWN_MS) return;
  lastOpenAt = now;
  void syncOnce("open");
}

function visible(): boolean {
  try {
    return document.visibilityState !== "hidden";
  } catch {
    return true;
  }
}

async function tick(): Promise<void> {
  let settings: ScheduleSettings;
  try {
    settings = await readSettings();
  } catch {
    return; // settings are unreadable; try again next tick
  }
  if (settings.intervalMinutes <= 0) return;
  if (settings.idleOnly && !visible()) return;
  if (Date.now() - lastRunAt < settings.intervalMinutes * 60_000) return;
  await syncOnce("interval");
}

/** Start the interval check; one scheduler per page, however often this runs. */
export function startSyncScheduler(): void {
  if (timer !== null) return;
  timer = setInterval(() => {
    void tick();
  }, CHECK_MS);
}

/** Test seam: forget the scheduler's memory. */
export function resetSyncScheduler(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  running = false;
  lastRunAt = 0;
  lastOpenAt = 0;
}
