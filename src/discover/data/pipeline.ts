/**
 * The one place a source scene is dropped or kept.
 *
 * Every view — the overview, latest, trending, performers — reads the
 * same output, so the rules live here once: owned by either key, ignored by a
 * scene or by every one of its library performers, duplicate codes across
 * sources.
 */
import { localDateStr } from "@/lib/dates";
import { type Box, shapeBoxItem } from "./box";
import { hostOf, type LinkedPerformer } from "./source";

export interface PipelineItem {
  endpoint: string;
  boxName?: string;
  box: { name?: string; endpoint: string; api_key: string };
  _dp: true;
  scene: Record<string, unknown>;
  images: unknown[];
}

export interface ActorGroup {
  performer: LinkedPerformer;
  items: PipelineItem[];
  newest: string;
}

export interface PipelineResult {
  latest: PipelineItem[];
  actorsWithNew: ActorGroup[];
}

/** The ignore records, read once per pass rather than per scene. */
export interface IgnoreSource {
  scenes(): Record<string, unknown>;
  performers(): Record<string, unknown>;
}

/**
 * One catalog row and the source it came from.
 *
 * The feed is mixed now: the store holds every configured source's rows and
 * the page reads them together, so the source is a property of the row, not of
 * the page. Everything that is keyed by source — the ignore records, the
 * owned mirror, the item's own box — asks the row, not the selection.
 */
export interface PipelineScene {
  scene: Record<string, unknown>;
  /** The row's own source (lower-cased endpoint). */
  endpoint: string;
}

export interface PipelineInput {
  scenes: PipelineScene[];
  /** Every configured source, for the items' box wrappers. */
  boxes: Box[];
  ownedKeys: Record<string, true>;
  linked: LinkedPerformer[];
  ignore?: IgnoreSource | null;
  /** The local date; injected so a test can pin "today". */
  today?: string;
}

function boxByEndpoint(boxes: readonly Box[]): (endpoint: string) => Box {
  const known = new Map<string, Box>();
  for (const box of boxes) {
    known.set(String(box.endpoint).toLowerCase(), box);
  }
  return (endpoint) =>
    known.get(endpoint) ?? { endpoint, host: hostOf(endpoint) };
}

export function filterPipeline(input: PipelineInput): PipelineResult {
  const { boxFor, ownedKeys, linked } = {
    boxFor: boxByEndpoint(input.boxes ?? []),
    ownedKeys: input.ownedKeys,
    linked: input.linked,
  };
  const linkedByStashId: Record<string, LinkedPerformer> = {};
  for (const performer of linked)
    linkedByStashId[performer.stashId] = performer;
  const today = input.today ?? localDateStr(new Date());
  const seenCode: Record<string, true> = {};
  const latest: PipelineItem[] = [];
  const byActor: Record<string, ActorGroup> = {};

  let ignoreScenes: Record<string, unknown> = {};
  let ignorePerformers: Record<string, unknown> = {};
  try {
    ignoreScenes = input.ignore?.scenes() ?? {};
    ignorePerformers = input.ignore?.performers() ?? {};
  } catch {
    /* an unavailable ignore store only means nothing is hidden */
  }

  for (const row of input.scenes) {
    if (!row?.scene) continue;
    const scene = row.scene;
    const endpoint = String(row.endpoint ?? "").toLowerCase();
    const endpointPrefix = `${endpoint}:`;
    const endpointKey = endpointPrefix + String(scene.id).toLowerCase();
    if (ignoreScenes[endpointKey]) continue;
    if (ownedKeys[endpointKey]) continue;
    if (scene.code) {
      const codeKey = `code:${String(scene.code).trim().toLowerCase()}`;
      if (ownedKeys[codeKey]) continue;
      if (seenCode[codeKey]) continue;
      seenCode[codeKey] = true;
    }

    // Skipping a scene because its performer is ignored needs *every* library
    // performer in it to be ignored: if A is ignored and B is not, B's query can
    // still return it, so the scene stays.
    const performers =
      (scene.performers as Array<{
        performer?: { id?: string | number; name?: string };
      }> | null) ?? [];
    let libraryCount = 0;
    let ignoredCount = 0;
    for (const entry of performers) {
      const performer = entry?.performer;
      if (!performer?.id) continue;
      if (!linkedByStashId[String(performer.id)]) continue;
      libraryCount++;
      if (
        ignorePerformers[endpointPrefix + String(performer.id).toLowerCase()]
      ) {
        ignoredCount++;
      }
    }
    if (libraryCount && ignoredCount === libraryCount) continue;

    const item = shapeBoxItem(boxFor(endpoint), scene) as PipelineItem;
    // A scene dated in the future is not released yet; the feed lists
    // what is out, and the entity tabs show the rest with a countdown.
    if (typeof scene.release_date === "string" && scene.release_date > today) {
      continue;
    }
    latest.push(item);

    // Per-performer counts are taken before the cap is applied: the overview
    // reports "N new", not "N after the cap".
    for (const entry of performers) {
      const performer = entry?.performer;
      if (!performer?.id) continue;
      const local = linkedByStashId[String(performer.id)];
      if (!local) continue;
      let group = byActor[local.localId];
      if (!group) {
        group = { performer: local, items: [], newest: "" };
        byActor[local.localId] = group;
      }
      group.items.push(item);
      const date = scene.release_date;
      if (typeof date === "string" && date > group.newest) group.newest = date;
    }
  }

  const byDateDesc = (a: PipelineItem, b: PipelineItem) =>
    String(b.scene.release_date || "").localeCompare(
      String(a.scene.release_date || "")
    );
  latest.sort(byDateDesc);

  const actorsWithNew = Object.keys(byActor)
    .map((id) => {
      const group = byActor[id] as ActorGroup;
      group.items.sort(byDateDesc);
      return group;
    })
    .sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return String(b.newest).localeCompare(String(a.newest));
    });

  return {
    latest: latest,
    actorsWithNew,
  };
}
