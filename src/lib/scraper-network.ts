/**
 * Which media hosts this browser can reach, remembered per host.
 *
 * The verdict is coarse on purpose: one check decides whether a rule's media
 * is loaded from its own host or cached by the backend, the way an indexer's
 * connection test decides a whole chain. It is a browser fact — two readers
 * can have different routes — so it lives in this browser's localStorage, not
 * in the plugin's server settings, and it expires after a day so a changed
 * proxy or a lifted block is noticed without a page reload.
 */
import { probeImage, probeVideo } from "./media-probe";

export interface HostVerdict {
  ok: boolean;
  at: number;
}

export type MediaKind = "image" | "video";

const KEY = "SDR:scraperHosts";
export const HOST_TTL_MS = 24 * 3600 * 1000;

/** The lower-cased hostname of a URL, or "" when it has none. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Every stored verdict, without the expiry check. */
export function readHostVerdicts(): Record<string, HostVerdict> {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

/** The stored verdicts that are still inside the day's window. */
export function freshHostVerdicts(
  now = Date.now()
): Record<string, HostVerdict> {
  const out: Record<string, HostVerdict> = {};
  for (const [host, verdict] of Object.entries(readHostVerdicts())) {
    if (verdict && now - Number(verdict.at ?? 0) < HOST_TTL_MS) {
      out[host] = { ok: verdict.ok === true, at: Number(verdict.at ?? 0) };
    }
  }
  return out;
}

/** One host's fresh verdict, or undefined when it was never checked. */
export function hostVerdict(
  host: string,
  now = Date.now()
): HostVerdict | undefined {
  return freshHostVerdicts(now)[host];
}

/** Records an answer and returns it. */
export function rememberHost(
  host: string,
  ok: boolean,
  now = Date.now()
): HostVerdict {
  const verdict = { ok, at: now };
  if (!host) return verdict;
  const map = readHostVerdicts();
  map[host] = verdict;
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // A blocked store only costs the memo.
  }
  return verdict;
}

/**
 * A host's own root, asked without CORS: a network failure (no route, a wall)
 * rejects, while any HTTP answer — even a 403 — proves the host is reachable.
 */
async function probeHost(host: string, timeoutMs = 6000): Promise<boolean> {
  if (typeof fetch !== "function") return true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(`https://${host}/`, {
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks one host now, ignoring any stored answer. A sample from the catalog
 * is the accurate check (a real image or preview); without one, the host root
 * still catches a wall or a missing route.
 */
export async function testHost(
  host: string,
  sample = "",
  kind: MediaKind = "image"
): Promise<HostVerdict> {
  const ok = sample
    ? await (kind === "video" ? probeVideo(sample) : probeImage(sample))
    : await probeHost(host);
  return rememberHost(host, ok);
}

/** The stored verdict when it is fresh, otherwise a check. */
export async function ensureHostVerdict(
  host: string,
  sample = "",
  kind: MediaKind = "image"
): Promise<boolean> {
  const cached = hostVerdict(host);
  if (cached) return cached.ok;
  return (await testHost(host, sample, kind)).ok;
}
