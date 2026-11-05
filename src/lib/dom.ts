/**
 * DOM helpers that are not tied to a feature.
 */

/**
 * Copies text, falling back when the clipboard API is not there.
 *
 * `navigator.clipboard` only exists in a secure context. A Stash reached over
 * the LAN by IP is plain HTTP, where it is `undefined` and calling it throws
 * synchronously — the visible symptom is a button that does nothing at all.
 * The fallback is the old textarea + `execCommand`, which works there.
 */
export function copyText(text: string | null | undefined): Promise<void> {
  const value = text === null || text === undefined ? "" : String(text);

  const legacy = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);

      let ok = false;
      try {
        area.select();
        area.setSelectionRange(0, area.value.length);
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(area);

      if (ok) resolve();
      else reject(new Error("copy failed"));
    });

  try {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(value).catch(legacy);
    }
  } catch {
    // Clipboard exists but refused to start: fall through to the fallback.
  }
  return legacy();
}
