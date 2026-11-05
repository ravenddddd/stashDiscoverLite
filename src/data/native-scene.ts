/**
 * A catalog item presented as the `Scene` shape Stash's components expect.
 *
 * `SceneCard` and friends read fields the catalog does not store — files,
 * paths, markers, groups, galleries. They are filled with empty values here so
 * the copied component can render without branching on our data model.
 */
import type { BoxScene } from "../api/box-types";

export interface NativeScenePerformer {
  id: string;
  name: string;
  image_path: string;
  disambiguation: string | null;
  gender: string | null;
}

export interface NativeScene {
  id: string;
  title: string;
  code: string;
  date: string;
  details: string;
  duration: number;
  rating100: number | null;
  o_counter: number;
  organized: boolean;
  studio: { id: string; name: string; image_path: string } | null;
  performers: NativeScenePerformer[];
  tags: Array<{ id: string; name: string }>;
  files: unknown[];
  paths: {
    screenshot: string;
    preview: string;
    stream: string;
    vtt: string;
  };
  scene_markers: unknown[];
  groups: unknown[];
  galleries: unknown[];
}

export interface NativeSceneSource {
  scene: BoxScene;
  endpoint?: string;
  images?: Array<{ url: string }>;
}

export function toNativeScene(item: NativeSceneSource): NativeScene {
  const scene = item.scene;
  const images = (
    item.images && item.images.length > 0 ? item.images : (scene.images ?? [])
  )
    .map((image) => image?.url ?? "")
    .filter(Boolean);

  return {
    id: String(scene.id ?? ""),
    title: scene.title ?? "",
    code: scene.code ?? "",
    date: scene.release_date ?? "",
    details: scene.details ?? "",
    duration: scene.duration ?? 0,
    rating100: null,
    o_counter: 0,
    organized: false,
    studio: scene.studio
      ? {
          id: String(scene.studio.id ?? ""),
          name: scene.studio.name ?? "",
          image_path: "",
        }
      : null,
    performers: (scene.performers ?? [])
      .map((entry) => entry?.performer)
      .filter((performer) => Boolean(performer?.id))
      .map((performer) => ({
        id: String(performer?.id ?? ""),
        name: performer?.name ?? "",
        image_path: performer?.images?.[0]?.url ?? "",
        disambiguation: null,
        gender: null,
      })),
    tags: (scene.tags ?? [])
      .map((tag) => ({ id: String(tag?.id ?? ""), name: tag?.name ?? "" }))
      .filter((tag) => Boolean(tag.id || tag.name)),
    files: [],
    paths: {
      screenshot: images[0] ?? "",
      preview: "",
      stream: "",
      vtt: "",
    },
    scene_markers: [],
    groups: [],
    galleries: [],
  };
}
