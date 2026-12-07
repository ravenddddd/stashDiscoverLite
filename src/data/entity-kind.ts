/**
 * The three library entities the plugin's state field lives on.
 *
 * A data-layer type so the API wrapper can name it without importing a
 * feature: `src/api/` sits below `features/`.
 */
export type EntityKind = "performer" | "studio" | "tag";
