/**
 * The window one entity's works read asks for.
 *
 * The standalone entity pages and the injected tab walk the same source
 * window; only the policy around the read differs. Keeping the query shape
 * here means the two surfaces cannot disagree about which fields make a new
 * list or which source answers it.
 */
import type { SceneWindowInput } from "@/data/scene-window";
import {
  streamSceneWindow,
  storedSceneWindow,
  type SceneWindowSource,
} from "@/data/scene-window";

export interface EntityWorksQuery extends SceneWindowInput {
  stream?: boolean;
}

type ReadMode = "stored" | "stream" | "trended";

function readMode(query: EntityWorksQuery): ReadMode {
  if (query.trended === true) return "trended";
  if (query.stream === true) return "stream";
  return "stored";
}

/** The source that answers one page of this query. */
export function entityWorksSource(query: EntityWorksQuery): SceneWindowSource {
  const { stream: _stream, ...input } = query;
  return readMode(query) === "stored"
    ? storedSceneWindow(input)
    : streamSceneWindow(input);
}

/**
 * The read's identity for a paged machine: every input that makes a new list.
 * The window (page) itself is not part of it.
 */
export function entityWorksSignature(query: EntityWorksQuery): string {
  return [
    query.box.endpoint,
    query.entityType,
    [...query.stashIds].sort().join(","),
    query.perPage,
    query.sort ?? "date",
    query.direction ?? "desc",
    String(query.seed ?? 0),
    query.q ?? "",
    readMode(query),
    query.coStarred === true ? "co" : "all",
    query.since ?? "",
    query.includeOwned ? "owned" : "missing",
    JSON.stringify(query.criteria),
  ].join("|");
}
