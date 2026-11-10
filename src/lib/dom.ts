/**
 * DOM helpers that are not tied to a feature.
 */
import copyTextToClipboard from "copy-text-to-clipboard";

/**
 * Copies text, with a fallback for a Stash reached over plain HTTP.
 *
 * `navigator.clipboard` only exists in a secure context, and a Stash opened by
 * IP on the LAN is not one — calling it there throws synchronously, which the
 * user sees as a button that does nothing. `copy-text-to-clipboard` drives a
 * hidden textarea with `execCommand`, which works on that host, and puts the
 * focus and the selection back afterwards; a hand-rolled fallback tends to
 * forget that, leaving the pressed button unfocused.
 *
 * Resolves when the browser accepted the copy, rejects when it refused.
 */
export function copyText(text: string | null | undefined): Promise<void> {
  try {
    const value = text === null || text === undefined ? "" : String(text);
    return copyTextToClipboard(value)
      ? Promise.resolve()
      : Promise.reject(new Error("copy failed"));
  } catch (error) {
    // A host without the APIs the library expects still gets a rejection, not
    // a synchronous throw at the click handler.
    return Promise.reject(error);
  }
}
