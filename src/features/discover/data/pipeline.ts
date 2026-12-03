/**
 * The one place a source scene is dropped or kept.
 *
 * v20 moved ownership and ignore filtering into the catalog query, and there
 * is no cross-source merge: the feed is one row per source, read with
 * `missing_only` and without ignored rows. What is left here is the shared
 * post-processing the views were written against — the "released" check and
 * the per-performer grouping the overview shows.
 */
import { localDateStr } from "@/lib/dates";
import { type Box, shapeBoxItem } from "./box";
import { hostWithPort } from "@/lib/box-url";
import type { LinkedPerformer } from "./source";

export interface PipelineItem {
  endpoint: string;
  boxName?: string;
  box: { name?: string; endpoint: string };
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

/**
 * One catalog row and the source it came from.
 *
 * The feed is mixed: the store holds every configured source's rows and the
 * page reads them together, so the source is a property of the row, not of
 * the page.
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
  linked: LinkedPerformer[];
  /** The local date; injected so a test can pin "today". */
  today?: string;
  /** Keep scenes dated in the future (the "include unreleased" setting). */
  includeUpcoming?: boolean;
}

function boxByEndpoint(boxes: readonly Box[]): (endpoint: string) => Box {
  const known = new Map<string, Box>();
  for (const box of boxes) {
    known.set(String(box.endpoint).toLowerCase(), box);
  }
  return (endpoint) =>
    known.get(endpoint) ?? { endpoint, host: hostWithPort(endpoint) };
}

export function filterPipeline(input: PipelineInput): PipelineResult {
  const boxFor = boxByEndpoint(input.boxes ?? []);
  const linked = input.linked ?? [];
  const linkedByStashId: Record<string, LinkedPerformer> = {};
  for (const performer of linked)
    linkedByStashId[performer.stashId] = performer;
  const today = input.today ?? localDateStr(new Date());
  const latest: PipelineItem[] = [];
  const byActor: Record<string, ActorGroup> = {};

  for (const row of input.scenes) {
    if (!row?.scene) continue;
    const scene = row.scene;
    const endpoint = String(row.endpoint ?? "").toLowerCase();
    const item = shapeBoxItem(boxFor(endpoint), scene) as PipelineItem;
    // A scene dated in the future is not released yet; the feed lists what is
    // out. (The catalog's own filter already did this for the store reads;
    // this keeps the rule in one place for every caller.) The "include
    // unreleased" setting is the one caller that keeps them.
    if (
      !input.includeUpcoming &&
      typeof scene.release_date === "string" &&
      scene.release_date > today
    ) {
      continue;
    }
    latest.push(item);

    const performers =
      (scene.performers as Array<{
        performer?: { id?: string | number };
      }> | null) ?? [];
    for (const entry of performers) {
      const performer = entry?.performer;
      if (!performer?.id) continue;
      const local = linkedByStashId[String(performer.id)];
      // In the library is not the same question as followed. The feed already
      // selected scenes by the subscription scope (any subscribed performer,
      // studio or tag on them), so a co-star who is not subscribed would
      // otherwise be listed with their scenes: "new releases" is the list of
      // performers *you* follow.
      if (local?.state !== "subscribed") continue;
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

  // The rows keep the order the read answered in: the store sorts a feed
  // (date, name, the seeded shuffle, …), and re-sorting here would undo the
  // reader's choice.
  const byDateDesc = (a: PipelineItem, b: PipelineItem) =>
    String(b.scene.release_date || "").localeCompare(
      String(a.scene.release_date || "")
    );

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
