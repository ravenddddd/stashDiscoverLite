/**
 * The little the settings page needs from the Discover page.
 *
 * Both live in this bundle but in different features, and the settings page has
 * to refill the Discover page's source list and ask it to re-read after a
 * source changes. Importing the page itself is what made the two features
 * import each other (doc/architecture.md names the cycle). The page registers
 * these handlers when it installs; the settings page calls them.
 *
 * Optional throughout: on a page whose Discover side never installed, a
 * settings action leaves the caller's own state alone rather than throwing.
 */
export interface DiscoverBridge {
  /** The sources the page holds, as the settings page lists them. */
  boxes?(): unknown[];
  /** Replace them, and let the page repaint. */
  setBoxes?(boxes: unknown[]): void;
  /** Clear the datasets and read the current view again. */
  reload?(): void;
  /** A toast, in Stash's own shape. */
  toast?(text: unknown, options?: { variant?: "danger" }): void;
}

let registered: DiscoverBridge = {};

export function setDiscoverBridge(next: DiscoverBridge): void {
  registered = next;
}

export function discoverBridge(): DiscoverBridge {
  return registered;
}
