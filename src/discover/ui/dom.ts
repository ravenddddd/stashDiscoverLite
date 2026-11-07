/**
 * The Discover page's small DOM helpers.
 *
 * Everything here is page-local and pure over the item shape. Icons are Stash's
 * Font Awesome definitions, imported from `native/stash.ts`.
 */
import { localDateStr } from "@/lib/dates";
import { t } from "@/lib/i18n";

/** The parts of a discover item these helpers read. */
export interface DiscoverSceneLike {
  title?: string | null;
  code?: string | null;
  details?: string | null;
  release_date?: string | null;
  studio?: { name?: string | null } | null;
  performers?: Array<{
    performer?: { name?: string | null } | null;
  } | null> | null;
  tags?: Array<{ name?: string | null } | null> | null;
}

export interface DiscoverItemLike {
  scene?: DiscoverSceneLike | null;
  boxName?: string | null;
}

/** "updated 3 min ago", in the reader's language. */
export function relTime(ts: number | null | undefined): string {
  if (!ts) return "";
  const seconds = Math.floor((Date.now() - ts) / 1000);
  if (seconds < 60) return t("dp.relTime.now");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("dp.relTime.minutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("dp.relTime.hours", { n: hours });
  return t("dp.relTime.days", { n: Math.floor(hours / 24) });
}

/**
 * A letter avatar for a performer the source has no picture for: a coloured
 * gradient with the first character, as a data URI.
 */
export function letterAvatar(name: string | null | undefined): string {
  const palettes = [
    ["#1a2a3a", "#2d4a66"],
    ["#2a1a2e", "#533558"],
    ["#122a24", "#2c5546"],
    ["#301a1a", "#663535"],
    ["#1f1a2e", "#3f3566"],
    ["#2e2a14", "#5c5330"],
  ];
  let hash = 0;
  const text = String(name || "?");
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  const palette = palettes[hash % palettes.length] ?? palettes[0]!;
  const initial = text.trim().charAt(0) || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">\
<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1">\
<stop offset="0" stop-color="${palette[1]}"/><stop offset="1" stop-color="${palette[0]}"/></linearGradient></defs>\
<rect width="96" height="96" fill="url(#a)"/>\
<circle cx="48" cy="38" r="17" fill="#fff" fill-opacity=".55"/>\
<path d="M18 88c4-19 14-28 30-28s26 9 30 28z" fill="#fff" fill-opacity=".55"/>\
<text x="48" y="58" font-family="Segoe UI,sans-serif" font-size="28" font-weight="700" fill="#fff" fill-opacity=".9" text-anchor="middle">\
${initial.replace(/[<>&]/g, "")}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * "today" / "in 3d" — short on purpose: the badge sits on a card cover, and
 * "in 3 days" took a quarter of a 217px cover.
 */
export function daysUntilText(dstr: string): string {
  const target = new Date(`${dstr}T00:00:00`);
  const today = new Date(`${localDateStr(new Date())}T00:00:00`);
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (Number.isNaN(days) || days <= 0) return t("dp.daysUntil.today");
  return t("dp.daysUntil.in", { n: days });
}

/**
 * The text a search matches against. Tags are included because the performer
 * tab's Discover already matched them — the same word must not give different
 * results in the two places.
 */
export function itemHaystack(item: DiscoverItemLike): string {
  const scene = item.scene || {};
  return [
    scene.title,
    scene.code,
    scene.details,
    scene.studio?.name,
    (scene.performers || []).map((entry) => entry?.performer?.name).join(" "),
    (scene.tags || []).map((tag) => tag?.name).join(" "),
    item.boxName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** The page's sort choices; "hot" keeps the order the source returned. */
export function sortItems<T extends DiscoverItemLike>(
  list: readonly T[],
  sort: string
): T[] {
  const out = list.slice();
  if (sort === "date-asc") {
    out.sort((a, b) =>
      String(a.scene?.release_date || "").localeCompare(
        String(b.scene?.release_date || "")
      )
    );
  } else if (sort === "title") {
    out.sort((a, b) =>
      String(a.scene?.title || a.scene?.code || "").localeCompare(
        String(b.scene?.title || b.scene?.code || "")
      )
    );
  } else if (sort === "hot") {
    // The source's own ranking; leave the order alone.
  } else {
    out.sort((a, b) =>
      String(b.scene?.release_date || "").localeCompare(
        String(a.scene?.release_date || "")
      )
    );
  }
  return out;
}

/** The list narrowed by a search box, matching the same haystack. */
export function filterItems<T extends DiscoverItemLike>(
  list: readonly T[],
  query: string
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return list.slice();
  return list.filter((item) => itemHaystack(item).includes(needle));
}
