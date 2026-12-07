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
  date: string;
  studio: string;
  screenshot: string;
  organized: boolean;
  updatedAt: string;
  height: number;
}

interface Row {
  id?: unknown;
  title?: unknown;
  code?: unknown;
  date?: unknown;
  studio?: { name?: unknown } | null;
  paths?: { screenshot?: unknown } | null;
  organized?: unknown;
  updated_at?: unknown;
  files?: Array<{ height?: unknown }> | null;
}

const FIELDS = `
  id
  title
  code
  date
  studio { name }
  paths { screenshot }
  organized
  updated_at
  files { height }
`;

const QUERY = `query($filter: SceneFilterType, $find: FindFilterType) {
  findScenes(scene_filter: $filter, filter: $find) {
    count
    scenes {${FIELDS}}
  }
}`;

/** A download row already names the local record: ask for it directly. */
const FIND_SCENE = `query($id: ID!) {
  findScene(id: $id) {${FIELDS}}
}`;

const cache = new Map<string, LocalScene[]>();

/** The picker's order: organized, else the most recently updated. */
export function orderLocalScenes(scenes: LocalScene[]): LocalScene[] {
  // An organized record is the one the reader curated, so it leads; the id is
  // a stable last word between records Stash touched at the same instant.
  return [...scenes].sort(
    (a, b) =>
      Number(b.organized) - Number(a.organized) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.id.localeCompare(b.id)
  );
}

function normalize(rows: Row[] | undefined): LocalScene[] {
  const out: LocalScene[] = [];
  for (const row of rows ?? []) {
    const id = String(row?.id ?? "");
    if (!id) continue;
    out.push({
      id,
      title: String(row?.title ?? ""),
      code: String(row?.code ?? ""),
      date: String(row?.date ?? ""),
      studio: String(row?.studio?.name ?? ""),
      screenshot: String(row?.paths?.screenshot ?? ""),
      organized: row?.organized === true,
      updatedAt: String(row?.updated_at ?? ""),
      height: Number(row?.files?.[0]?.height) || 0,
    });
  }
  return orderLocalScenes(out);
}

function targetOf(item: unknown): {
  endpoint: string;
  sceneId: string;
  localId: string;
} | null {
  const row = item as {
    endpoint?: unknown;
    box?: { endpoint?: unknown } | null;
    scene?: { id?: unknown };
    localId?: unknown;
    local_id?: unknown;
  } | null;
  const endpoint = String(row?.endpoint ?? row?.box?.endpoint ?? "");
  const sceneId = String(row?.scene?.id ?? "");
  const localId = String(row?.localId ?? row?.local_id ?? "");
  if (!localId && !(endpoint && sceneId)) return null;
  return { endpoint, sceneId, localId };
}

export function useLocalScenes(item: unknown): {
  scenes: LocalScene[];
  loading: boolean;
} {
  const target = targetOf(item);
  // The box id is the identity that can have several local records; a ledger
  // row's `localId` is only a hint (and the fallback when no box id exists).
  const key = target
    ? target.endpoint && target.sceneId
      ? `${target.endpoint.toLowerCase()}:${target.sceneId.toLowerCase()}`
      : `local:${target.localId}`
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
    // The download page knows one local record, but the same box id may be
    // linked to duplicates; list them all and let the reader choose.
    const pending =
      target.endpoint && target.sceneId
        ? callGQL<{ findScenes?: { scenes?: Row[] } }>(QUERY, {
            filter: {
              stash_id_endpoint: {
                endpoint: target.endpoint,
                stash_id: target.sceneId,
                modifier: "EQUALS",
              },
            },
            // Every local record: a picker that hid some would be lying about
            // the library. `-1` is Stash's "no page limit".
            find: { per_page: -1 },
          }).then((data) => normalize(data?.findScenes?.scenes))
        : callGQL<{ findScene?: Row | null }>(FIND_SCENE, {
            id: target.localId,
          }).then((data) => normalize(data?.findScene ? [data.findScene] : []));
    pending
      .then((rows) => {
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
  }, [key, target?.localId, target?.endpoint, target?.sceneId]);

  return { scenes: scenes ?? [], loading: scenes === null };
}
