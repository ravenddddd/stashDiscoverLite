/**
 * The custom field carrying the reader's subscribed/ignored state.
 *
 * It lives here rather than in the entity API so the link lookups
 * (`performer-links`, `tag-links`) can read it without importing a feature:
 * `src/data/` sits below `features/`. The API module re-exports it, so the
 * call sites that already name it there keep working.
 */

export const STATE_FIELD = "plugin.stashDiscoverLite.state";

export type EntityState = "subscribed" | "ignored";

/** The state a custom-field value names, or null for anything else. */
export function stateOf(value: unknown): EntityState | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  return text === "subscribed" || text === "ignored" ? text : null;
}
