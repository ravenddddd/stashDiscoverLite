/**
 * Loads an image off-screen to learn whether it can be shown.
 *
 * "timeout" is deliberately distinct from "error": a slow host is not a
 * failure, and callers keep their static fallback instead of caching a miss.
 */
export function probeUrl(
  url: string | null | undefined,
  timeoutMs = 15_000
): Promise<"ok" | "error" | "timeout"> {
  return new Promise((resolve) => {
    if (!url) {
      resolve("error");
      return;
    }
    const image = new Image();
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      image.onload = null;
      image.onerror = null;
      resolve("timeout");
    }, timeoutMs);
    image.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve("ok");
    };
    image.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve("error");
    };
    image.src = url;
  });
}
