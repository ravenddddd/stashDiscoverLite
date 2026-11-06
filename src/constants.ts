/**
 * The plugin's identity and the events it puts on the document.
 *
 * `PLUGIN_ID` is the manifest's file name; Stash's configuration map and the
 * asset routes are keyed by it. The event names carry the `sdr:` prefix so a
 * listener can tell this plugin's events from the host's or another plugin's.
 */

export const PLUGIN_ID = "stashDiscover-ravend";
export const PLUGIN_VERSION = "3.31.147";

export const SCENE_SAVED_EVENT = "sdr:scene-saved";
export const SCENE_VIEWED_EVENT = "sdr:scene-viewed";
/** Fired after a catalog sync wrote at least one page. */
export const CATALOG_SYNCED_EVENT = "sdr:catalog-synced";
