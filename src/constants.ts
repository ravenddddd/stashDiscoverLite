/**
 * The plugin's identity and the events it puts on the document.
 *
 * `PLUGIN_ID` is the manifest's file name; Stash's configuration map and the
 * asset routes are keyed by it. The event names carry the `sdl:` prefix so a
 * listener can tell this plugin's events from the host's or another plugin's.
 */

export const PLUGIN_ID = "stashDiscoverLite";

/**
 * The Discover page's address.
 *
 * It matches the plugin ID today, but the two are independent: the page is a
 * view of its own, and this is the name it is linked and bookmarked under.
 */
export const DISCOVER_PATH = "/plugins/stashDiscoverLite";

export const PLUGIN_VERSION = "3.31.1180";

export const SCENE_SAVED_EVENT = "sdl:scene-saved";
/** A decision landed somewhere: listeners re-read the truth above. */
export const DECISION_EVENT = "sdl:decision-changed";
