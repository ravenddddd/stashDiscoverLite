/**
 * The local scenes a box id maps to, for the "in the library" dialog.
 *
 * The ownership mirror says *whether* the library has the scene; it carries
 * no local id. One GraphQL read by the box's stash-id link answers which
 * local records share it — usually one, but duplicates are allowed — and
 * gives the facts the picker lists. An empty answer is not an error: the
 * mirror is a snapshot, so a row can outlive the link it was read with.
 */
import { callGQL } from "@/api/stash";
import { React } from "@/ui/react";

export interface LocalScene {
  id: string;
  title: string;
  code: string;
  organized: boolean;
  updatedAt: string;
  size: number;
  height: number;
  path: string;
}

interface Row {
  id?: unknown;
  title?: unknown;
  code?: unknown;
  organized?: unknown;
  updated_at?: unknown;
  files?: Array<{ size?: unknown; height?: unknown; path?: unknown }> | null;
}

const QUERY = `query($filter: SceneFilterType, $find: FindFilterType) {
  findScenes(scene_filter: $filter, filter: $find) {
    count
    scenes {
      id
      title
      code
      organized
      updated_at
      files { size height path }
    }
  }
}`;

const cache = new Map<string, LocalScene[]>();

function normalize(rows: Row[] | undefined): LocalScene[] {
  const out: LocalScene[] = [];
  for (const row of rows ?? []) {
    const id = String(row?.id ?? "");
    if (!id) continue;
    const file = row?.files?.[0] ?? null;
    out.push({
      id,
      title: String(row?.title ?? ""),
      code: String(row?.code ?? ""),
      organized: row?.organized === true,
      updatedAt: String(row?.updated_at ?? ""),
      size: Number(file?.size) || 0,
      height: Number(file?.height) || 0,
      path: String(file?.path ?? ""),
    });
  }
  // Largest first, then newest; the id is a stable last word.
  return out.sort(
    (a, b) =>
      b.size - a.size ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.id.localeCompare(b.id)
  );
}

function targetOf(item: unknown): { endpoint: string; sceneId: string } | null {
  const row = item as {
    endpoint?: unknown;
    box?: { endpoint?: unknown } | null;
    scene?: { id?: unknown };
  } | null;
  const endpoint = String(row?.endpoint ?? row?.box?.endpoint ?? "");
  const sceneId = String(row?.scene?.id ?? "");
  return endpoint && sceneId ? { endpoint, sceneId } : null;
}

export function useOwnedScenes(item: unknown): {
  scenes: LocalScene[];
  loading: boolean;
} {
  const target = targetOf(item);
  const key = target
    ? `${target.endpoint.toLowerCase()}:${target.sceneId.toLowerCase()}`
    : "";
  const [scenes, setScenes] = React.useState<LocalScene[] | null>(() =>
    key ? (cache.get(key) ?? null) : []
  );

  React.useEffect(() => {
    if (!key || !target) {
      setScenes([]);
      return;
    }
    const hit = cache.get(key);
    if (hit) {
      setScenes(hit);
      return;
    }
    let live = true;
    setScenes(null);
    callGQL<{ findScenes?: { count?: number; scenes?: Row[] } }>(QUERY, {
      filter: {
        stash_id_endpoint: {
          endpoint: target.endpoint,
          stash_id: target.sceneId,
          modifier: "EQUALS",
        },
      },
      find: { per_page: 50 },
    })
      .then((data) => {
        const rows = normalize(data?.findScenes?.scenes);
        // An empty answer is the snapshot gap, not a fact worth remembering:
        // a later open may find the library settled.
        if (rows.length) cache.set(key, rows);
        if (live) setScenes(rows);
      })
      .catch((error: unknown) => {
        console.warn(
          "[SDL] owned scene lookup failed:",
          (error as Error | null)?.message ?? error
        );
        if (live) setScenes([]);
      });
    return () => {
      live = false;
    };
  }, [key, target?.endpoint, target?.sceneId]);

  return { scenes: scenes ?? [], loading: scenes === null };
}
