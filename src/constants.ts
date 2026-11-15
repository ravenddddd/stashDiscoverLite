/**
 * The plugin's identity and the events it puts on the document.
 *
 * `PLUGIN_ID` is the manifest's file name; Stash's configuration map and the
 * asset routes are keyed by it. The event names carry the `sdl:` prefix so a
 * listener can tell this plugin's events from the host's or another plugin's.
 */

import { repoFileUrl } from "./lib/repo-url";

export const PLUGIN_ID = "stashDiscoverLite";

/** The repository this bundle was built from; the build substitutes it. */
declare const __SDL_REPO__: string | undefined;

export const REPO_URL = typeof __SDL_REPO__ === "string" ? __SDL_REPO__ : "";

/**
 * The Discover page's address.
 *
 * It matches the plugin ID today, but the two are independent: the page is a
 * view of its own, and this is the name it is linked and bookmarked under.
 */
export const DISCOVER_PATH = "/plugins/stashDiscoverLite";

/** The page that documents the schema the version tile reports. */
export const SCHEMA_DOC_URL = repoFileUrl(REPO_URL, "doc/schema.md");

/** The README's Docker / Linux section: where a reader without Python is sent. */
export const SETUP_DOC_URL = repoFileUrl(REPO_URL, "README.md#docker--linux");

export const PLUGIN_VERSION = "3.31.906";

export const SCENE_SAVED_EVENT = "sdl:scene-saved";
/** A decision landed somewhere: listeners re-read the truth above. */
export const DECISION_EVENT = "sdl:decision-changed";
/** Fired after a catalog sync wrote at least one page. */
