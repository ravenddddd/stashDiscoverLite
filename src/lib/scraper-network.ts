/**
 * Which media hosts this browser can reach, remembered per host.
 *
 * The verdict is coarse on purpose: one check decides whether a rule's shots
 * are loaded from its own host or cached by the backend, the way an indexer's
 * connection test decides a whole chain. It is a browser fact — two readers
 * can have different routes — so it lives in this browser's localStorage, not
 * in the plugin's server settings, and it expires after a day so a changed
 * proxy or a lifted block is noticed without a page reload.
 *
 * The probe is an `<img>` on purpose. Stash's page CSP allows images from any
 * host (`img-src data: *`) but keeps `connect-src` to `'self'` and
 * `media-src` to `blob:`/'self', so a `fetch()` or an external `<video>`
 * would be refused even on a browser that can see the site.
 */
import { probeImage } from "./media-probe";

export interface HostVerdict {
  ok: boolean;
  at: number;
}

const KEY = "SDL:scraperHosts";
export const HOST_TTL_MS = 24 * 3600 * 1000;

/** The lower-cased hostname of a URL (no port), or "" when it has none. */
export function hostnameOf(url: string): string {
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
 * Checks one host now, ignoring any stored answer. The sample is a real image
 * from the catalog — the only media type the page CSP lets across origins.
 */
export async function testHost(
  host: string,
  sample: string
): Promise<HostVerdict> {
  if (!sample) return hostVerdict(host) ?? { ok: false, at: 0 };
  return rememberHost(host, await probeImage(sample));
}

/** The stored verdict when it is fresh, otherwise a check. */
export async function ensureHostVerdict(
  host: string,
  sample: string
): Promise<boolean> {
  const cached = hostVerdict(host);
  if (cached) return cached.ok;
  return (await testHost(host, sample)).ok;
}
