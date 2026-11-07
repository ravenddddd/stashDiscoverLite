/**
 * The one place a source scene is dropped or kept.
 *
 * Every view — the overview, follows, studios, the unread badge — reads the
 * same output, so the rules live here once: owned by either key, ignored by a
 * scene or by every one of its library performers, duplicate codes across
 * sources, and the per-performer cap that keeps one actor from filling a page.
 */
import { localDateStr } from "@/lib/dates";
import { capPerActor } from "../state";
import { type Box, shapeBoxItem } from "./box";
import type { LinkedPerformer } from "./source";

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
  preview: PipelineItem[];
  actorsWithNew: ActorGroup[];
}

/** The ignore records, read once per pass rather than per scene. */
export interface IgnoreSource {
  scenes(): Record<string, unknown>;
  performers(): Record<string, unknown>;
}

export interface PipelineInput {
  scenes: unknown[];
  box: Box;
  ownedKeys: Record<string, true>;
  linked: LinkedPerformer[];
  ignore?: IgnoreSource | null;
  /** The local date; injected so a test can pin "today". */
  today?: string;
}

export function filterPipeline(input: PipelineInput): PipelineResult {
  const { box, ownedKeys, linked } = input;
  const linkedByStashId: Record<string, LinkedPerformer> = {};
  for (const performer of linked)
    linkedByStashId[performer.stashId] = performer;
  const today = input.today ?? localDateStr(new Date());
  const seenCode: Record<string, true> = {};
  const latest: PipelineItem[] = [];
  const preview: PipelineItem[] = [];
  const byActor: Record<string, ActorGroup> = {};

  let ignoreScenes: Record<string, unknown> = {};
  let ignorePerformers: Record<string, unknown> = {};
  try {
    ignoreScenes = input.ignore?.scenes() ?? {};
    ignorePerformers = input.ignore?.performers() ?? {};
  } catch {
    /* an unavailable ignore store only means nothing is hidden */
  }
  const endpointPrefix = `${String(box.endpoint).toLowerCase()}:`;

  for (const raw of input.scenes) {
    if (!raw || typeof raw !== "object") continue;
    const scene = raw as Record<string, unknown>;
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

    const item = shapeBoxItem(box, scene) as PipelineItem;
    const future =
      typeof scene.release_date === "string" && scene.release_date > today;
    (future ? preview : latest).push(item);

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
  const byDateAsc = (a: PipelineItem, b: PipelineItem) =>
    String(a.scene.release_date || "").localeCompare(
      String(b.scene.release_date || "")
    );
  latest.sort(byDateDesc);
  preview.sort(byDateAsc);

  /** At most `capPerActor` scenes per performer; a scene with no match is kept. */
  function capByActor(list: PipelineItem[]): PipelineItem[] {
    const seenPerFormer: Record<string, number> = {};
    return list.filter((item) => {
      const performers =
        (item.scene.performers as Array<{
          performer?: { id?: string | number };
        }> | null) ?? [];
      let keep = false;
      let matched = false;
      for (const entry of performers) {
        const performer = entry?.performer;
        if (!performer?.id) continue;
        const local = linkedByStashId[String(performer.id)];
        if (!local) continue;
        matched = true;
        if ((seenPerFormer[local.localId] || 0) < capPerActor()) keep = true;
      }
      if (!matched) return true;
      if (keep) {
        for (const entry of performers) {
          const performer = entry?.performer;
          if (!performer?.id) continue;
          const local = linkedByStashId[String(performer.id)];
          if (local) {
            seenPerFormer[local.localId] =
              (seenPerFormer[local.localId] || 0) + 1;
          }
        }
      }
      return keep;
    });
  }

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
    latest: capByActor(latest),
    preview: capByActor(preview),
    actorsWithNew,
  };
}
