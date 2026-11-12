/**
 * Whether this browser can load an image URL at all.
 *
 * The modal and the settings page ask this before trusting a `cache: auto`
 * rule's source: an image that never fires `load` means the browser has no
 * route to the host (or the host refuses the hotlink), so the backend should
 * cache the gallery instead. The timeout keeps a hanging request from holding
 * the page forever.
 *
 * Images are the only cross-origin media Stash's page CSP allows
 * (`img-src data: *`); `connect-src` and `media-src` are closed, which is why
 * there is no fetch or video probe here.
 */
export function probeImage(url: string, timeoutMs = 6000): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof Image === "undefined") {
      // No DOM to probe from: leave the source URL alone.
      resolve(true);
      return;
    }
    const image = new Image();
    let settled = false;
    const timer = setTimeout(() => done(false), timeoutMs);
    function done(ok: boolean): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(ok);
    }
    image.onload = () => done(true);
    image.onerror = () => done(false);
    image.src = url;
  });
}
