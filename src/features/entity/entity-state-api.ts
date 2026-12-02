/**
 * The subscribed/ignored state, read and written through Stash's own GraphQL.
 *
 * The state is one custom field on the performer, studio or tag
 * (`plugin.stashDiscoverLite.state`, `subscribed` or `ignored`), so the page
 * can reach it with the session it already has — no plugin operation, no
 * Python process, and a round trip on the scale of Stash's own favourite heart
 * rather than one slow enough to need a spinner. One field rather than two
 * flags because the two states are exclusive: setting one is what clears the
 * other.
 *
 * The write names only the one key: Stash's update inputs take `{partial}` to
 * set it and `{remove}` to take it off, so there is no map to read back and
 * rewrite, and no other field of the entity is touched. The mutation asks for
 * nothing but the id, which is what keeps Stash's own Apollo cache exactly as
 * it was — the page does not re-render underneath the reader because a state
 * changed.
 *
 * A value Stash's editor let through that is neither state reads as "no
 * state": the field is a string in Stash's UI, and a typo must not make the
 * plugin believe something.
 */
import { callGQL } from "@/api/stash";
import { STATE_FIELD, type EntityState } from "@/data/state-field";

export { STATE_FIELD };
export type { EntityState };
export type EntityKind = "performer" | "studio" | "tag";

interface Kind {
  /** `findPerformer`, which takes an id */
  find: string;
  /** `findPerformers`, which takes the filter */
  list: string;
  collection: string;
  filterType: string;
  filterKey: string;
  update: string;
  updateInput: string;
}

const KINDS: Record<EntityKind, Kind> = {
  performer: {
    find: "findPerformer",
    list: "findPerformers",
    collection: "performers",
    filterType: "PerformerFilterType",
    filterKey: "performer_filter",
    update: "performerUpdate",
    updateInput: "PerformerUpdateInput",
  },
  studio: {
    find: "findStudio",
    list: "findStudios",
    collection: "studios",
    filterType: "StudioFilterType",
    filterKey: "studio_filter",
    update: "studioUpdate",
    updateInput: "StudioUpdateInput",
  },
  tag: {
    find: "findTag",
    list: "findTags",
    collection: "tags",
    filterType: "TagFilterType",
    filterKey: "tag_filter",
    update: "tagUpdate",
    updateInput: "TagUpdateInput",
  },
};

/** `performer:12` — the key the set, the switch and the card marks share. */
export function entityStateKey(kind: EntityKind, id: string): string {
  return `${kind}:${id}`;
}

/** The field's value as a state; anything else (including a typo) is none. */
export function asState(value: unknown): EntityState | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  return text === "subscribed" || text === "ignored" ? text : null;
}

function singleQuery(kind: Kind): string {
  return `query($id:ID!){${kind.find}(id:$id){custom_fields}}`;
}

function listQuery(kind: Kind): string {
  return (
    `query($f:${kind.filterType}!){${kind.list}(${kind.filterKey}:$f,` +
    `filter:{per_page:-1}){${kind.collection}{id custom_fields}}}`
  );
}

/**
 * The filter that asks for the field's presence.
 *
 * `MATCHES_REGEX` with `.+` is "the key exists and holds something", which is
 * the whole of what the state means; an `EXISTS`-style modifier would not be
 * true of Stash's map-valued custom fields.
 */
function presenceVariables(): Record<string, unknown> {
  return {
    f: {
      custom_fields: [
        {
          field: STATE_FIELD,
          value: [".+"],
          modifier: "MATCHES_REGEX",
        },
      ],
    },
  };
}

/**
 * One entity's state, or `null` when it has none (or Stash does not hold it).
 *
 * One row by id, so this is the cheap answer the page waits for.
 */
export async function fetchState(
  kind: EntityKind,
  id: string
): Promise<EntityState | null> {
  const spec = KINDS[kind];
  const data = await callGQL<
    Record<string, { custom_fields?: Record<string, string> | null } | null>
  >(singleQuery(spec), { id });
  const entity = data?.[spec.find];
  if (!entity) return null;
  return asState(entity.custom_fields?.[STATE_FIELD]);
}

/** Every entity with a state, as `kind:id` -> state. */
export async function fetchStates(): Promise<Map<string, EntityState>> {
  const states = new Map<string, EntityState>();
  await Promise.all(
    (Object.keys(KINDS) as EntityKind[]).map(async (kind) => {
      const spec = KINDS[kind];
      const data = await callGQL<
        Record<
          string,
          | Record<string, Array<{ id?: string; custom_fields?: unknown }>>
          | undefined
        >
      >(listQuery(spec), presenceVariables());
      const rows = data?.[spec.list]?.[spec.collection] ?? [];
      for (const row of rows) {
        const id = String(row?.id ?? "");
        const state = asState(
          (row?.custom_fields as Record<string, unknown> | undefined)?.[
            STATE_FIELD
          ]
        );
        if (id && state) states.set(entityStateKey(kind, id), state);
      }
    })
  );
  return states;
}

/** Set the state, or clear it. Resolves once Stash has accepted the write. */
export async function writeState(
  kind: EntityKind,
  id: string,
  state: EntityState | null
): Promise<void> {
  const spec = KINDS[kind];
  const mutation = `mutation($input:${spec.updateInput}!){${spec.update}(input:$input){id}}`;
  const custom_fields = state
    ? { partial: { [STATE_FIELD]: state } }
    : { remove: [STATE_FIELD] };
  await callGQL(mutation, { input: { id, custom_fields } });
}
