/**
 * Turning a box scene into a Jackett query.
 *
 * Three shapes each win on a different kind of release:
 *
 * - a catalogue code is the only stable key for JAV (Japanese titles are not
 *   in the torrent names);
 * - `YY MM DD <performer>` matches western releases, whose file names carry
 *   the date and the performer but usually not the title;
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

/**
 * True when the value is shaped like a catalogue number.
 *
 * A box's `code` is not necessarily one — some boxes put an external id there
 * that looks like `site.example-6097`, and searching Jackett with it returns
 * unrelated releases.
 */
export function looksLikeCode(value: unknown): boolean {
  const s = String(value ?? "").trim();
  if (!s || s.length > 24) return false;
  if (/[\s.]/.test(s)) return false; // a space or a domain dot is not a code
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return false; // uuid
  if (/^\d{6}[-_]\d{2,4}$/.test(s)) return true; // 051424_001 style uncensored
  if (!/\d/.test(s)) return false; // no digit: slug or title
  // SSIS-001 / T28-123 / FC2-PPV-1234567 / 1pondo-123456
  return /^[A-Za-z0-9]{2,12}[-_](?:\d{2,7}|[A-Za-z]{2,4}[-_]\d{1,7})$/.test(s);
}

/** The performer a date query names: a woman when there is one, else the first. */
export function queryPerformer(
  scene: QueryScene | null | undefined
): { name?: string | null; gender?: string | null } | null {
  const list: Array<{ name?: string | null; gender?: string | null }> = [];
  for (const raw of scene?.performers ?? []) {
    if (!raw) continue;
    // A scene row and a detail row nest the performer differently.
    const performer = raw.performer ?? raw;
    if (performer.name) list.push(performer);
  }
  if (!list.length) return null;
  // Western torrent names mostly carry the women; an all-male scene falls
  // back to the first performer, since a bare date matches a crowd.
  const want = list.filter((p) => {
    const g = String(p.gender ?? "").toUpperCase();
    return g === "FEMALE" || g === "TRANSGENDER_FEMALE";
  });
  return want[0] ?? list[0] ?? null;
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

/** `{ q, kind }`, or null when the scene has nothing worth searching. */
export function searchQueryFor(
  scene: QueryScene | null | undefined
): SearchQuery | null {
  const code = String(scene?.code ?? "").trim();
  const title = String(scene?.title ?? "").trim();
  const date = queryDate(scene);
  const performer = queryPerformer(scene);
  if (code && looksLikeCode(code)) return { q: code, kind: "code" };
  // The performer's name has to be Latin for a date query: JAV performer
  // names are usually CJK, and `26 11 05 北岡果林` only wastes a request.
  if (date && performer?.name && /[A-Za-z]/.test(performer.name)) {
    return { q: `${date} ${performer.name}`, kind: "date" };
  }
  if (title) return { q: title, kind: "title" };
  return code ? { q: code, kind: "code" } : null;
}

/**
 * The alternatives offered when nothing was found.
 *
 * Only the title: a code-shaped value is already the first choice, and a
 * non-code `code` is exactly the word to avoid.
 */
export function searchQueryAlts(
  scene: QueryScene | null | undefined
): SearchQuery[] {
  const primary = searchQueryFor(scene);
  if (!primary) return [];
  const title = String(scene?.title ?? "").trim();
  if (!title || title === primary.q) return [];
  return [{ q: title, kind: "title" }];
}

/** The kind of an accepted query, or "" when the user edited it. */
export function searchKindOf(
  candidates: readonly SearchQuery[],
  query: string
): string {
  return candidates.find((candidate) => candidate.q === query)?.kind ?? "";
}
