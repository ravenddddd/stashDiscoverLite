/**
 * The local performer index and the four-step "is this the same person?" plan.
 *
 * One `findPerformers(per_page:-1)` call builds three tables — by stash id, by
 * normalised name, by normalised alias — and every decision after that is a
 * pure lookup. Nothing here writes to Stash: the caller shows "link N, create
 * M" before running a single mutation.
 *
 * The index must be built from the **untrimmed** list. Trimming it to
 * performers that already carry the current source's id would fill `byStashId`
 * with the only cases step 1 can already answer, and steps 2 and 3 would never
 * fire — which is precisely the case they exist for.
 */
import { nameVariants, normalizeNameKey, pushUniqueById } from "../lib/names";
import type {
  BoxPerformerCandidate,
  LocalPerformerRecord,
  PerformerIndex,
  PerformerPlan,
  RawLocalPerformer,
  StashIdLink,
} from "./performer-types";

/** The list for `key`, created on first use. */
function bucketFor(
  table: Record<string, LocalPerformerRecord[]>,
  key: string
): LocalPerformerRecord[] {
  const existing = table[key];
  if (existing) return existing;
  const created: LocalPerformerRecord[] = [];
  table[key] = created;
  return created;
}

/** Build the index from the rows a `findPerformers` call returned. */
export function buildPerformerIndex(
  endpoint: string,
  performers: readonly RawLocalPerformer[],
  at: number = Date.now()
): PerformerIndex {
  const ep = String(endpoint ?? "").toLowerCase();
  const index: PerformerIndex = {
    byStashId: {},
    byName: {},
    byAlias: {},
    at,
  };

  for (const performer of performers) {
    if (!performer?.id) continue;
    const record: LocalPerformerRecord = {
      id: performer.id,
      name: performer.name ?? null,
      image_path: performer.image_path ?? null,
      stash_ids: performer.stash_ids ?? [],
      aliases: (performer.alias_list ?? []).filter(
        (alias): alias is string => typeof alias === "string"
      ),
    };

    for (const link of performer.stash_ids ?? []) {
      if (link?.stash_id && String(link.endpoint ?? "").toLowerCase() === ep) {
        index.byStashId[String(link.stash_id).toLowerCase()] = record;
      }
    }

    const nameKey = normalizeNameKey(performer.name);
    if (nameKey) {
      pushUniqueById(bucketFor(index.byName, nameKey), record);
    }

    // A box sometimes sends every alias as one comma-joined string
    // ("An Mitsumi, Fujii Ranran, 蜜美杏, …"); keeping it whole would make only
    // the first name findable.
    for (const alias of performer.alias_list ?? []) {
      for (const part of String(alias ?? "").split(/[,、;/]/)) {
        const key = normalizeNameKey(part);
        if (!key) continue;
        pushUniqueById(bucketFor(index.byAlias, key), record);
      }
    }
  }

  return index;
}

/** Record a freshly linked or created performer so later steps see it. */
export function indexRemember(
  index: PerformerIndex | null | undefined,
  record: LocalPerformerRecord | null | undefined,
  _endpoint: string,
  stashId: string
): void {
  if (!index || !record) return;
  index.byStashId[String(stashId).toLowerCase()] = record;
  const nameKey = normalizeNameKey(record.name);
  if (nameKey) {
    pushUniqueById(bucketFor(index.byName, nameKey), record);
  }
}

/**
 * True when this local performer already carries a *different* id from the
 * same source.
 *
 * Having ids from other sources is normal — stash_ids is a multi-source array
 * — and must not count as evidence of a different person.
 */
export function hasSameSourceConflict(
  record: LocalPerformerRecord,
  endpoint: string | null | undefined,
  stashId: string | number
): boolean {
  const ep = String(endpoint ?? "").toLowerCase();
  return (record.stash_ids ?? []).some(
    (link: StashIdLink) =>
      link?.stash_id &&
      String(link.endpoint ?? "").toLowerCase() === ep &&
      String(link.stash_id) !== String(stashId)
  );
}

/**
 * Decide what to do with one box performer.
 *
 * Order matters: an id match wins outright; a name match is only accepted when
 * exactly one candidate survives the same-source check; aliases are the last
 * resort before "new". Two surviving candidates mean "ambiguous" — creating a
 * second profile would be worse than asking.
 */
export function planPerformer(
  endpoint: string | null | undefined,
  boxPerformer: BoxPerformerCandidate,
  index: PerformerIndex
): PerformerPlan {
  const ep = String(endpoint ?? "").toLowerCase();
  const boxId = String(boxPerformer.id ?? "");
  const name = String(boxPerformer.name ?? "");

  const byId = index.byStashId[boxId.toLowerCase()];
  if (byId) return { boxId, name, how: "id", rec: byId };

  const nameHits: LocalPerformerRecord[] = [];
  for (const variant of nameVariants(boxPerformer.name)) {
    const key = normalizeNameKey(variant);
    for (const record of index.byName[key] ?? []) {
      pushUniqueById(nameHits, record);
    }
  }
  const usableNames = nameHits.filter(
    (record) => !hasSameSourceConflict(record, ep, boxId)
  );
  if (usableNames.length === 1) {
    return { boxId, name, how: "name", rec: usableNames[0] ?? null };
  }
  if (usableNames.length > 1) {
    return { boxId, name, how: "ambiguous", rec: null };
  }

  const aliasKeys: string[] = [];
  const candidates = nameVariants(boxPerformer.name).concat(
    (boxPerformer.aliases ?? []).filter(
      (alias): alias is string => typeof alias === "string"
    )
  );
  for (const candidate of candidates) {
    const key = normalizeNameKey(candidate);
    if (key && !aliasKeys.includes(key)) aliasKeys.push(key);
  }

  const aliasHits: LocalPerformerRecord[] = [];
  for (const key of aliasKeys) {
    for (const record of index.byAlias[key] ?? []) {
      pushUniqueById(aliasHits, record);
    }
  }
  const usableAliases = aliasHits.filter(
    (record) => !hasSameSourceConflict(record, ep, boxId)
  );
  if (usableAliases.length === 1) {
    return { boxId, name, how: "alias", rec: usableAliases[0] ?? null };
  }

  return { boxId, name, how: "new", rec: null };
}

/** Plan a list, skipping rows with no id and repeating ids. */
export function planPerformerList(
  endpoint: string | null | undefined,
  performers: readonly (BoxPerformerCandidate | null | undefined)[],
  index: PerformerIndex
): PerformerPlan[] {
  const plan: PerformerPlan[] = [];
  const seen: Record<string, true> = {};
  for (const performer of performers) {
    if (!performer?.id) continue;
    const key = String(performer.id).toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    plan.push(planPerformer(endpoint, performer, index));
  }
  return plan;
}
