/**
 * The plugin's identity and the events it puts on the document.
 *
 * `PLUGIN_ID` is the manifest's file name; Stash's configuration map and the
 * asset routes are keyed by it. The event names carry the `sdr:` prefix so a
 * listener can tell this plugin's events from the host's or another plugin's.
 */

export const PLUGIN_ID = "stashDiscover-ravend";
/**
 * The Discover page's address.
 *
 * It is deliberately not the plugin ID: the page is a view of its own, and
 * this is the name it is linked and bookmarked under.
 */
declare const __SDR_SCHEMA_DOC__: string | undefined;

export const DISCOVER_PATH = "/plugins/stashDiscoverLite";
/**
 * The page that documents the schema the version tile reports.
 *
 * Substituted at build time from the repository being built (see
 * `tools/repo.mjs`), so a fork points at its own copy. Empty when the build
 * could not resolve one, which hides the link rather than guessing.
 */
export const SCHEMA_DOC_URL =
  typeof __SDR_SCHEMA_DOC__ === "string" ? __SDR_SCHEMA_DOC__ : "";
export const PLUGIN_VERSION = "3.31.738";

export const SCENE_SAVED_EVENT = "sdr:scene-saved";
/** Fired after a catalog sync wrote at least one page. */
export const CATALOG_SYNCED_EVENT = "sdr:catalog-synced";
