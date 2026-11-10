/**
 * What a scene card shows, independent of how it is built.
 *
 * The current DOM card decides title fallbacks, which badges appear and how
 * long the duration is; the React card will read the same values from here, so
 * the two cannot drift while the migration is in progress.
 */
import type { BoxScene } from "@/api/box-types";
import { localDateStr } from "@/lib/dates";
import { formatDuration } from "@/lib/format";

export interface SceneCardInput {
  scene: BoxScene;
  boxName?: string;
  images?: Array<{ url: string }>;
}

export interface SceneCardContext {
  zoom: number;
  sourceCount: number;
  showIgnored: boolean;
  ignored: boolean;
  /** This session's decision for the scene, if it has one. */
  decision?: "wanted" | "ignored" | null;
  /** Injected in tests; defaults to today's local date. */
  today?: string;
}

export interface SceneCardPerformer {
  id: string;
  name: string;
  image: string;
}

export interface SceneCardView {
  zoom: number;
  title: string;
  code: string;
  date: string;
  details: string;
  studio: string;
  studioId: string;
  /** The box studio's logo; empty when the source has none. */
  studioImage: string;
  duration: string;
  performers: SceneCardPerformer[];
  tags: Array<{ id: string; name: string }>;
  images: string[];
  /** Source pill text; empty when there is only one source. */
  boxBadge: string;
  ignoredBadge: boolean;
  previewBadge: boolean;
  /** Wanted or ignored: the card's popover row says so with an icon. */
  decision: "wanted" | "ignored" | null;
}

export function buildSceneCardView(
  item: SceneCardInput,
  context: SceneCardContext
): SceneCardView {
  const scene = item.scene;
  const today = context.today ?? localDateStr(new Date());

  const images = (item.images ?? scene.images ?? [])
    .map((image) => image?.url ?? "")
    .filter(Boolean);

  const performers: SceneCardPerformer[] = [];
  for (const entry of scene.performers ?? []) {
    const performer = entry?.performer;
    if (!performer?.id) continue;
    performers.push({
      id: String(performer.id),
      name: performer.name ?? "",
      image: performer.images?.[0]?.url ?? "",
    });
  }

  return {
    zoom: context.zoom,
    title: scene.title || scene.code || "",
    code: scene.code ?? "",
    date: scene.release_date ?? "",
    details: scene.details ?? "",
    studio: scene.studio?.name ?? "",
    studioId: String(scene.studio?.id ?? ""),
    studioImage: String(scene.studio?.image ?? ""),
    duration: formatDuration(scene.duration),
    performers,
    tags: (scene.tags ?? [])
      .map((tag) => ({ id: String(tag?.id ?? ""), name: tag?.name ?? "" }))
      .filter((tag) => Boolean(tag.id || tag.name)),
    images,
    boxBadge: context.sourceCount > 1 ? (item.boxName ?? "") : "",
    ignoredBadge: context.showIgnored && context.ignored,
    previewBadge: !!scene.release_date && scene.release_date > today,
    decision:
      context.decision ??
      (context.showIgnored && context.ignored ? "ignored" : null),
  };
}
