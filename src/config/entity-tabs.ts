/**
 * The tabs each Discover entity page has.
 *
 * One set per kind. The address parser and the page's tab state read them, so
 * a new tab is accepted here and in the panel's tab bar; the bar draws the
 * tabs whose reads it was given, in its own order.
 */
import type { EntityKind } from "@/data/entity-kind";

export const ENTITY_TABS = {
  performer: ["recent", "scenes", "discover", "costars", "hot"],
  studio: ["recent", "scenes", "discover"],
  tag: ["recent", "scenes", "discover"],
} as const satisfies Record<EntityKind, readonly string[]>;

/** The tab a page opens on when the address names none. */
export const DEFAULT_ENTITY_TAB = "scenes" as const;

/** The tab names a page can show. */
export type EntityTab = (typeof ENTITY_TABS)[keyof typeof ENTITY_TABS][number];
