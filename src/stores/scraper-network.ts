/**
 * Which media hosts this browser can reach, for this tab.
 *
 * The verdict is coarse on purpose: one check decides whether a rule's shots
 * are loaded from its own host or cached by the backend, the way an indexer's
 * connection test decides a whole chain. It is a browser fact — two readers
 * can have different routes — so it lives in this tab's sessionStorage, never
 * on the server: a reload here keeps the answers, and a new tab starts empty.
 *
 * The modal and the settings card read the same store, so a probe in one is
 * visible in the other without either re-reading anything.
 *
 * The probe is an `<img>` on purpose. Stash's page CSP allows images from any
 * host (`img-src data: *`) but keeps `connect-src` to `'self'` and
 * `media-src` to `blob:`/'self`, so a `fetch()` or an external `<video>`
 * would be refused even on a browser that can see the site.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { probeImage } from "@/lib/media-probe";

export interface HostVerdict {
  ok: boolean;
  at: number;
}

interface HostVerdictStore {
  hosts: Record<string, HostVerdict>;
  remember(host: string, verdict: HostVerdict): void;
  clear(): void;
}

export const useHostVerdicts = create<HostVerdictStore>()(
  persist(
    (set) => ({
      hosts: {},
      remember: (host, verdict) =>
        set((state) => ({ hosts: { ...state.hosts, [host]: verdict } })),
      clear: () => set({ hosts: {} }),
    }),
    {
      name: "SDL:scraperHosts",
      storage: createJSONStorage(() => sessionStorage),
      // Only the answers are worth keeping; the actions are rebuilt.
      partialize: (state) => ({ hosts: state.hosts }),
    }
  )
);

/** Empty the map; tests start each case here. */
export function clearHostVerdicts(): void {
  useHostVerdicts.getState().clear();
}

/** The lower-cased hostname of a URL (no port), or "" when it has none. */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Records an answer and returns it. */
export function rememberHostVerdict(
  host: string,
  ok: boolean,
  now = Date.now()
): HostVerdict {
  const verdict = { ok, at: now };
  if (host) useHostVerdicts.getState().remember(host, verdict);
  return verdict;
}

/** How long one verdict is trusted before the host is checked again. */
const VERDICT_TTL_MS = 24 * 60 * 60 * 1000;

/** One host's verdict, or undefined when it was never checked or is stale. */
export function hostVerdict(
  host: string,
  now = Date.now()
): HostVerdict | undefined {
  const verdict = useHostVerdicts.getState().hosts[host];
  if (!verdict) return undefined;
  if (now - verdict.at > VERDICT_TTL_MS) return undefined;
  return verdict;
}

/**
 * Checks one host now, ignoring any remembered answer. The sample is a real
 * image from the catalog — the only media type the page CSP lets across
 * origins.
 */
const probes = new Map<string, Promise<HostVerdict>>();

export async function testHost(
  host: string,
  sample: string
): Promise<HostVerdict> {
  if (!sample) return hostVerdict(host) ?? { ok: false, at: 0 };
  const pending = probes.get(host);
  if (pending) return pending;
  const probe = (async () =>
    rememberHostVerdict(host, await probeImage(sample)))();
  probes.set(host, probe);
  try {
    return await probe;
  } finally {
    if (probes.get(host) === probe) probes.delete(host);
  }
}

/** The remembered verdict when there is one, otherwise a check. */
export async function ensureHostVerdict(
  host: string,
  sample: string
): Promise<boolean> {
  const cached = hostVerdict(host);
  if (cached) return cached.ok;
  return (await testHost(host, sample)).ok;
}
