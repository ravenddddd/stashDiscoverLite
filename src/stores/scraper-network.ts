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

/** One host's verdict, when this tab has probed it. */
export function getHostVerdict(host: string): HostVerdict | undefined {
  return useHostVerdicts.getState().hosts[host];
}

/** Records an answer; an empty host is only the answer, not a key. */
export function setHostVerdict(host: string, verdict: HostVerdict): void {
  if (!host) return;
  useHostVerdicts.getState().remember(host, verdict);
}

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
export function rememberHost(
  host: string,
  ok: boolean,
  now = Date.now()
): HostVerdict {
  const verdict = { ok, at: now };
  setHostVerdict(host, verdict);
  return verdict;
}

/** One host's verdict, or undefined when it was never checked. */
export function hostVerdict(host: string): HostVerdict | undefined {
  return getHostVerdict(host);
}

/**
 * Checks one host now, ignoring any remembered answer. The sample is a real
 * image from the catalog — the only media type the page CSP lets across
 * origins.
 */
export async function testHost(
  host: string,
  sample: string
): Promise<HostVerdict> {
  if (!sample) return hostVerdict(host) ?? { ok: false, at: 0 };
  return rememberHost(host, await probeImage(sample));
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
