/**
 * The order of the configured sources, and which of them are enabled.
 *
 * Stash keeps the plugin's settings as a flat map, so the list is one JSON
 * value under `sources` — the array itself, or the string older writes stored.
 * An entry names an endpoint; the display name always comes from Stash's own
 * configuration, so a renamed box keeps its new name without touching this
 * value.
 */
import { moveItem } from "@/lib/lists";
import { settingJson } from "@/config/settings-registry";

export interface SourceEntry {
  endpoint: string;
  enabled: boolean;
}

export interface SourceBox {
  endpoint: string;
  name?: string;
  /** `ok`, `unsupported`, `error`, or `unknown`; absent reads as unknown. */
  status?: string;
  version?: string;
  build_type?: string;
  detail?: string;
  failures?: number;
  retry_at?: number;
}

/** One source that carries an entity, and the ids it knows the entity by. */
export interface EntitySource {
  endpoint: string;
  /** The first id, for callers that only need one. */
  boxId: string;
  /** Every id this source links the entity to; its list is their union. */
  boxIds: string[];
  name: string;
}

/** The stored list, or null when the setting is missing or not a list. */
export function parseSourceOrder(raw: unknown): SourceEntry[] | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return null;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(data)) return null;
  const out: SourceEntry[] = [];
  for (const item of data) {
    const entry = item as { endpoint?: unknown; enabled?: unknown };
    const endpoint = String(entry?.endpoint ?? "").trim();
    if (!endpoint) continue;
    out.push({ endpoint, enabled: entry?.enabled !== false });
  }
  return out.length ? out : null;
}

/**
 * The saved order reconciled with the boxes Stash has configured now.
 *
 * A saved endpoint that is no longer configured is dropped. A configured box
 * the order does not mention is appended **off**: the list is the reader's
 * statement of which sources the plugin may use, so a box that was added in
 * Stash is not silently switched on behind their back — the settings page
 * shows it with its switch off, and one click enables it. With no saved list
 * yet, every box starts on: there is nothing authoritative to append against.
 */
export function reconcileSources(
  saved: SourceEntry[] | null | undefined,
  boxes: readonly SourceBox[],
  appendEnabled = false
): SourceEntry[] {
  const configured = new Set(boxes.map((box) => String(box.endpoint)));
  const out: SourceEntry[] = [];
  const seen = new Set<string>();
  for (const entry of saved ?? []) {
    if (!configured.has(entry.endpoint) || seen.has(entry.endpoint)) continue;
    seen.add(entry.endpoint);
    out.push({ endpoint: entry.endpoint, enabled: entry.enabled });
  }
  for (const box of boxes) {
    const endpoint = String(box.endpoint);
    if (seen.has(endpoint)) continue;
    seen.add(endpoint);
    out.push({ endpoint, enabled: appendEnabled });
  }
  return out;
}

/** The list the page should show: the stored one, or every box on. */
export function savedSources(
  settings: Record<string, unknown> | null | undefined,
  boxes: readonly SourceBox[]
): SourceEntry[] {
  const stored = parseSourceOrder(settingJson<unknown>(settings, "sources"));
  if (stored) return reconcileSources(stored, boxes);
  // No saved list yet: nothing is authoritative, so every box stays on.
  return reconcileSources(null, boxes, true);
}

/**
 * The settings' order with one source moved to the front.
 *
 * That is what the browser's pick means: "for this browser, this source comes
 * first".
 * A pick that is not configured, or is switched off, changes nothing.
 */
export function orderedSources(
  settings: Record<string, unknown> | null | undefined,
  boxes: readonly SourceBox[],
  preferred?: string | null
): SourceEntry[] {
  const order = savedSources(settings, boxes);
  const wanted = String(preferred ?? "").trim();
  // A pick that names the source the order already puts first is not an
  // override: the browser follows the order.
  const firstEnabled = order.find((entry) => entry.enabled)?.endpoint ?? "";
  if (!wanted || wanted === firstEnabled) return order;
  const at = order.findIndex(
    (entry) => entry.endpoint === wanted && entry.enabled
  );
  if (at <= 0) return order;
  const next = order.slice();
  const [moved] = next.splice(at, 1);
  if (moved) next.unshift(moved);
  return next;
}

/** The box the page reads with: the first enabled one, or null. */
export function firstEnabledSource<T extends SourceBox>(
  boxes: readonly T[],
  settings: Record<string, unknown> | null | undefined,
  preferred?: string | null
): T | null {
  for (const entry of orderedSources(settings, boxes, preferred)) {
    if (!entry.enabled) continue;
    const box = boxes.find(
      (candidate) => candidate.endpoint === entry.endpoint
    );
    if (box) return box;
  }
  return null;
}

/**
 * The sources that carry one entity, in the settings' enabled order.
 *
 * `stashIds` is the entity's links (an endpoint and the box id there); the
 * order and the enabled flag come from the settings, as everywhere else.
 */
export function entitySources(
  stashIds: ReadonlyArray<{
    endpoint?: string | null;
    stash_id?: string | null;
  }>,
  boxes: readonly SourceBox[],
  settings: Record<string, unknown> | null | undefined,
  nameFor: (endpoint: string, fallback?: string) => string
): EntitySource[] {
  const byEndpoint = new Map<string, string[]>();
  for (const link of stashIds) {
    const endpoint = String(link?.endpoint ?? "")
      .trim()
      .toLowerCase();
    const boxId = String(link?.stash_id ?? "").trim();
    if (!endpoint || !boxId) continue;
    const ids = byEndpoint.get(endpoint) ?? [];
    if (!ids.includes(boxId)) ids.push(boxId);
    byEndpoint.set(endpoint, ids);
  }
  const out: EntitySource[] = [];
  for (const entry of savedSources(settings, boxes)) {
    if (!entry.enabled) continue;
    const boxIds = byEndpoint.get(entry.endpoint.toLowerCase());
    if (!boxIds?.length) continue;
    const box = boxes.find(
      (candidate) => candidate.endpoint === entry.endpoint
    );
    out.push({
      endpoint: entry.endpoint,
      boxId: boxIds[0] ?? "",
      boxIds,
      name: nameFor(entry.endpoint, box?.name),
    });
  }
  return out;
}

/**
 * Which of those sources an entity page uses: the address's own choice, then
 * this browser's pick, then the settings' first enabled one.
 */
export function pickEntitySource(
  candidates: readonly EntitySource[],
  pageEndpoint?: string | null,
  preferred?: string | null
): EntitySource | null {
  const find = (wanted: string): EntitySource | undefined => {
    const lower = wanted.toLowerCase();
    return candidates.find(
      (candidate) => candidate.endpoint.toLowerCase() === lower
    );
  };
  const page = String(pageEndpoint ?? "").trim();
  if (page) {
    const found = find(page);
    if (found) return found;
  }
  const pick = String(preferred ?? "").trim();
  if (pick) {
    const found = find(pick);
    if (found) return found;
  }
  return candidates[0] ?? null;
}

/** The list with one entry moved to another position. */
export function moveSource(
  list: readonly SourceEntry[],
  from: number,
  to: number
): SourceEntry[] {
  return moveItem(list, from, to);
}
