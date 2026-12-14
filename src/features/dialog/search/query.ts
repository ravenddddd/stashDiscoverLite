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
  /** The release date; `production_date` is not a search field. */
  release_date?: string | null;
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
  const raw = String(scene?.release_date ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return null;
  return `${match[1]?.slice(2)} ${match[2]} ${match[3]}`;
}

/** The label that says how a query was derived. */
export function searchKindLabel(kind: string): string {
  switch (kind) {
    case "code":
      return t("native.scene_code");
    case "date":
      // Stash's own words: a date and a title are the same fields there.
      return t("native.date");
    case "title":
      return t("native.title");
    default:
      return "";
  }
}

/**
 * Every query the scene suggests, in the order they are worth trying.
 *
 * A field with no value has no candidate. Two fields may carry the same text
 * and keep one candidate each: they are different choices (with different
 * labels), even when they send the same query.
 */
export function searchQueries(
  scene: QueryScene | null | undefined
): SearchQuery[] {
  const code = String(scene?.code ?? "").trim();
  const title = String(scene?.title ?? "").trim();
  const date = queryDate(scene);
  const out: SearchQuery[] = [];
  const add = (q: string, kind: SearchKind) => {
    if (q) out.push({ q, kind });
  };
  add(code, "code");
  add(date ?? "", "date");
  add(title, "title");
  return out;
}

/** The kind of an accepted query, or "" when the user edited it. */
export function searchKindOf(
  candidates: readonly SearchQuery[],
  query: string
): string {
  return candidates.find((candidate) => candidate.q === query)?.kind ?? "";
}
