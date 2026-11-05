/**
 * A negative cache for cover images.
 *
 * Some box images fail: hot-linking to an external host, a dead file, a network
 * blip. When one fails the plugin moves to the next candidate, and remembering
 * the failure keeps a card from re-waiting on the same URL every time it is
 * rebuilt.
 *
 * The record lives in `sessionStorage` — it is a fact about this session's
 * network, not a preference — and it is short-lived on purpose: ten minutes
 * after a failure the URL may be retried in the background, because a burst of
 * concurrent requests produces false failures. Twelve hours after, the entry is
 * gone entirely.
 */

export const IMG_FAIL_KEY = "SDR:imgfail.v1";
export const IMG_FAIL_TTL = 12 * 3600 * 1000;
export const IMG_FAIL_RETRY = 10 * 60 * 1000;

export function animUrl(url: string): boolean {
  return /\.gif(?:$|[?#])/i.test(url) || /\.webp(?:$|[?#])/i.test(url);
}

export function hostOf(url: string): string {
  try {
    return new URL(url, location.href).host;
  } catch {
    return "";
  }
}

/**
 * Whether the first image needs a static fallback first: it is animated, or it
 * is on a different host than the second (an external hot-link).
 */
export function riskyFirst(list: string[] | null | undefined): boolean {
  if (!list || list.length < 2) return false;
  const first = hostOf(list[0] ?? "");
  return animUrl(list[0] ?? "") || (!!first && first !== hostOf(list[1] ?? ""));
}

export function imgFailMap(): Record<string, number> {
  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(IMG_FAIL_KEY) || "{}"
    ) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function save(map: Record<string, number>): void {
  try {
    sessionStorage.setItem(IMG_FAIL_KEY, JSON.stringify(map));
  } catch {
    // No storage: the cache is an optimisation, not a requirement.
  }
}

/** Whether the URL failed recently enough to skip. Expired entries are dropped. */
export function imgFailed(url: string): boolean {
  const map = imgFailMap();
  const at = map[url];
  if (!at) return false;
  if (Date.now() - at > IMG_FAIL_TTL) {
    delete map[url];
    save(map);
    return false;
  }
  return true;
}

export function markImgFailed(url: string): void {
  if (!url) return;
  const map = imgFailMap();
  map[url] = Date.now();
  save(map);
}

/** The failure's timestamp while it is still within the TTL, otherwise 0. */
export function imgFailTs(url: string): number {
  const at = imgFailMap()[url];
  return at && Date.now() - at <= IMG_FAIL_TTL ? at : 0;
}

export function clearImgFail(url: string): void {
  const map = imgFailMap();
  if (!url || !(url in map)) return;
  delete map[url];
  save(map);
}

/** Drops the whole cache: a manual refresh means "try again from scratch". */
export function clearAllImgFail(): void {
  try {
    sessionStorage.removeItem(IMG_FAIL_KEY);
  } catch {
    // Nothing to clear without storage.
  }
}
