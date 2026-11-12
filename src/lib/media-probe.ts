/**
 * Whether this browser can load a media URL at all.
 *
 * The modal and the settings page ask this before trusting a `cache: auto`
 * rule's source URL: media that never loads means the browser has no route to
 * the host (or the host refuses the hotlink), so the backend should cache it
 * instead. The timeout keeps a hanging request from holding the page forever.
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

/**
 * The same check for a video: metadata is a ranged request, so a host the
 * browser cannot reach fails before the reader ever presses play.
 */
export function probeVideo(url: string, timeoutMs = 6000): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve(true);
      return;
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    let settled = false;
    const timer = setTimeout(() => done(false), timeoutMs);
    function done(ok: boolean): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
      resolve(ok);
    }
    video.onloadedmetadata = () => done(true);
    video.onerror = () => done(false);
    video.src = url;
  });
}
