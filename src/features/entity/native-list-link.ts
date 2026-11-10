/**
 * Links from this plugin's counts into Stash's own lists.
 *
 * A count on the settings page answers "how many of this kind, on this source,
 * in this state"; the list it opens has to answer the same question, or the
 * reader is sent somewhere that disagrees with the number they clicked. Two
 * criteria do that: the state field (which lives on the library record) and a
 * stash id on that source (which is what "on this source" means) — ANDed, so
 * one performer linked on two boxes counts on each and appears in each list.
 */
import { stashListUrl } from "@/lib/stash-list";
import {
  type EntityKind,
  type EntityState,
  STATE_FIELD,
} from "./entity-state-api";

const LIST_OF: Record<EntityKind, string> = {
  performer: "performers",
  studio: "studios",
  tag: "tags",
};

/** The native list for one kind, filtered to a state and, given one, a source. */
export function entityStateListUrl(
  kind: EntityKind,
  state: EntityState,
  endpoint?: string | null
): string {
  const criteria: unknown[] = [
    {
      type: "custom_fields",
      value: [{ field: STATE_FIELD, value: [state], modifier: "EQUALS" }],
    },
  ];
  if (endpoint) {
    criteria.push({
      type: "stash_id_endpoint",
      value: { endpoint, stashID: "" },
      modifier: "NOT_NULL",
    });
  }
  return stashListUrl(LIST_OF[kind], criteria);
}
