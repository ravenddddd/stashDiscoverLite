/**
 * The three library entities the plugin's state field lives on.
 *
 * A data-layer type so the API wrapper can name it without importing a
 * feature: `src/api/` sits below `features/`.
 */
export type EntityKind = "performer" | "studio" | "tag";

/** The catalog keys of Stash's words for each kind, one and many. */
export const ENTITY_KIND_KEYS: Record<
  EntityKind,
  { one: string; many: string }
> = {
  performer: { one: "native.performer", many: "native.performers" },
  studio: { one: "native.studio", many: "native.studios" },
  tag: { one: "native.tag", many: "native.tags" },
};
