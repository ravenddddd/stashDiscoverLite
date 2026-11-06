/**
 * Turning a box scene into a Jackett query.
 *
 * Three shapes each win on a different kind of release:
 *
 * - a catalogue code is the only stable key for JAV (Japanese titles are not
 *   in the torrent names);
 * - `YY MM DD` matches western releases, whose file names carry the date;
 *   the performer can be appended by hand when it helps;
 * - the title is the fallback when neither is available.
 *
 * The choice is derived from the scene's own fields, not from a setting: one
 * browsing session mixes JAV and western scenes, and a global switch would be
 * wrong for one of them either way.
 */
import { t } from "@/lib/i18n";

/** The fields a query is built from; the box scene and its detail both fit. */
export interface QueryScene {
  code?: string | null;
  title?: string | null;
  release_date?: string | null;
  production_date?: string | null;
  performers?: Array<{
    as?: string | null;
    name?: string | null;
    gender?: string | null;
    performer?: {
      name?: string | null;
      gender?: string | null;
    } | null;
  } | null> | null;
}

export type SearchKind = "code" | "date" | "title";

export interface SearchQuery {
  q: string;
  kind: SearchKind;
}

/** `YYYY-MM-DD` to the two-digit `YY MM DD` torrent names use. */
export function queryDate(scene: QueryScene | null | undefined): string | null {
  const raw = String(
    scene?.release_date ?? scene?.production_date ?? ""
  ).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return null;
  return `${match[1]?.slice(2)} ${match[2]} ${match[3]}`;
}

/** The label that says how a query was derived. */
export function searchKindLabel(kind: string): string {
  switch (kind) {
    case "code":
      return t("search.kind.code");
    case "date":
      return t("search.kind.date");
    case "title":
      return t("search.kind.title");
    default:
      return "";
  }
}

/** Every query the scene suggests, in the order they are worth trying. */
export function searchQueries(
  scene: QueryScene | null | undefined
): SearchQuery[] {
  const code = String(scene?.code ?? "").trim();
  const title = String(scene?.title ?? "").trim();
  const date = queryDate(scene);
  const out: SearchQuery[] = [];
  const add = (q: string, kind: SearchKind) => {
    if (q && !out.some((candidate) => candidate.q === q)) {
      out.push({ q, kind });
    }
  };
  add(code, "code");
  add(date ?? "", "date");
  add(title, "title");
  return out;
}

/** `{ q, kind }`, or null when the scene has nothing worth searching. */
export function searchQueryFor(
  scene: QueryScene | null | undefined
): SearchQuery | null {
  return searchQueries(scene)[0] ?? null;
}

/** The kind of an accepted query, or "" when the user edited it. */
export function searchKindOf(
  candidates: readonly SearchQuery[],
  query: string
): string {
  return candidates.find((candidate) => candidate.q === query)?.kind ?? "";
}
