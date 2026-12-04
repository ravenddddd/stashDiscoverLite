/**
 * What a scene card shows, independent of how it is built.
 *
 * The current DOM card decides title fallbacks, which badges appear and how
 * long the duration is; the React card will read the same values from here, so
 * the two cannot drift while the migration is in progress.
 */
import type { BoxScene } from "@/api/box-types";
import { DEFAULT_RIBBON_KINDS, type RibbonKind } from "@/config/card-ribbon";
import { localDateStr } from "@/lib/dates";
import { formatDuration } from "@/lib/format";

export interface SceneCardInput {
  scene: BoxScene;
  images?: Array<{ url: string }>;
  /** Its place in the source's stored ranking, when the ranking holds it. */
  trendRank?: number | null;
  /** The stored ranking's row count for that source. */
  trendTotal?: number | null;
}

export interface SceneCardContext {
  zoom: number;
  showIgnored: boolean;
  ignored: boolean;
  /** This session's decision for the scene, if it has one. */
  decision?: "wanted" | "ignored" | null;
  /** The row is already in the library; it outranks a decision. */
  owned?: boolean;
  /**
   * The kinds that may paint the cover's ribbon, in the reader's order; the
   * first one that applies wins. Absent keeps the default order.
   */
  ribbon?: readonly RibbonKind[];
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
  previewBadge: boolean;
  /** Wanted or ignored: the card's popover row says so with an icon. */
  decision: "wanted" | "ignored" | null;
  /** In the library: the popover row says so with the box mark instead. */
  owned: boolean;
  /**
   * The status the cover's ribbon shows, or null when none applies; the
   * popover still lists every mark either way.
   */
  ribbonKind: RibbonKind | null;
  /** Its place in the stored ranking, and the ranking's size; null off it. */
  trendRank: number | null;
  trendTotal: number | null;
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

  const trendRank =
    typeof item.trendRank === "number" && item.trendRank > 0
      ? item.trendRank
      : null;
  const trendTotal =
    trendRank !== null &&
    typeof item.trendTotal === "number" &&
    item.trendTotal > 0
      ? item.trendTotal
      : null;

  const previewBadge = !!scene.release_date && scene.release_date > today;
  // Owned outranks an intention, as it does in the catalog's own state: the
  // card says "in the library", not what the reader once marked.
  const decision: "wanted" | "ignored" | null = context.owned
    ? null
    : (context.decision ??
      (context.showIgnored && context.ignored ? "ignored" : null));
  // The cover's one ribbon slot: the first kind the reader's order allows.
  const applies: Record<RibbonKind, boolean> = {
    preview: previewBadge,
    wanted: decision === "wanted",
    ignored: decision === "ignored",
    owned: context.owned === true,
    // The ranking's place wears the same corner the performers' does.
    rank: trendRank !== null,
  };
  const ribbonKind =
    (context.ribbon ?? DEFAULT_RIBBON_KINDS).find((kind) => applies[kind]) ??
    null;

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
    previewBadge,
    owned: context.owned === true,
    decision,
    ribbonKind,
    trendRank,
    trendTotal,
  };
}
