/**
 * The subscription flag, read and written through Stash's own GraphQL.
 *
 * The flag is a custom field on the performer, studio or tag
 * (`plugin.stashDiscoverLite.subscribed`), so the page can reach it with the
 * session it already has — no plugin operation, no Python process, and a round
 * trip on the scale of Stash's own favourite heart rather than one slow enough
 * to need a spinner.
 *
 * The write names only the one key: Stash's update inputs take `{partial}` to
 * set it and `{remove}` to take it off, so there is no map to read back and
 * rewrite, and no other field of the entity is touched. The mutation asks for
 * nothing but the id, which is what keeps Stash's own Apollo cache exactly as
 * it was — the page does not re-render underneath the reader because a flag
 * changed.
 *
 * The read asks for presence, not a value: a hand-edited `yes` counts as
 * subscribed, and clearing it removes the key rather than storing `"false"`.
 */
import { callGQL } from "@/api/stash";

export const SUBSCRIBED_FIELD = "plugin.stashDiscoverLite.subscribed";

export type SubscriptionKind = "performer" | "studio" | "tag";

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

const KINDS: Record<SubscriptionKind, Kind> = {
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
export function subscriptionKey(kind: SubscriptionKind, id: string): string {
  return `${kind}:${id}`;
}

function singleQuery(kind: Kind): string {
  return `query($id:ID!){${kind.find}(id:$id){custom_fields}}`;
}

function listQuery(kind: Kind): string {
  return (
    `query($f:${kind.filterType}!){${kind.list}(${kind.filterKey}:$f,` +
    `filter:{per_page:-1}){${kind.collection}{id}}}`
  );
}

/**
 * The filter that asks for the field's presence.
 *
 * `MATCHES_REGEX` with `.+` is "the key exists and holds something", which is
 * the whole of what the flag means; an `EXISTS`-style modifier would not be
 * true of Stash's map-valued custom fields.
 */
function presenceVariables(): Record<string, unknown> {
  return {
    f: {
      custom_fields: [
        {
          field: SUBSCRIBED_FIELD,
          value: [".+"],
          modifier: "MATCHES_REGEX",
        },
      ],
    },
  };
}

/**
 * Whether one entity is subscribed, or `null` when Stash does not hold it.
 *
 * One row by id, so this is the cheap answer the switch waits for.
 */
export async function fetchFlag(
  kind: SubscriptionKind,
  id: string
): Promise<boolean | null> {
  const spec = KINDS[kind];
  const data = await callGQL<
    Record<string, { custom_fields?: Record<string, string> | null } | null>
  >(singleQuery(spec), { id });
  const entity = data?.[spec.find];
  if (!entity) return null;
  return SUBSCRIBED_FIELD in (entity.custom_fields ?? {});
}

/** Every subscribed entity, as the `kind:id` keys the marks are drawn from. */
export async function fetchKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  await Promise.all(
    (Object.keys(KINDS) as SubscriptionKind[]).map(async (kind) => {
      const spec = KINDS[kind];
      const data = await callGQL<
        Record<string, Record<string, Array<{ id?: string }>> | undefined>
      >(listQuery(spec), presenceVariables());
      const rows = data?.[spec.list]?.[spec.collection] ?? [];
      for (const row of rows) {
        const id = String(row?.id ?? "");
        if (id) keys.add(subscriptionKey(kind, id));
      }
    })
  );
  return keys;
}

/** Set the flag, or take it off. Resolves once Stash has accepted the write. */
export async function writeFlag(
  kind: SubscriptionKind,
  id: string,
  on: boolean
): Promise<void> {
  const spec = KINDS[kind];
  const mutation = `mutation($input:${spec.updateInput}!){${spec.update}(input:$input){id}}`;
  const custom_fields = on
    ? { partial: { [SUBSCRIBED_FIELD]: "true" } }
    : { remove: [SUBSCRIBED_FIELD] };
  await callGQL(mutation, { input: { id, custom_fields } });
}
