/**
 * The Discover page's small DOM helpers.
 *
 * Everything here is page-local: `el` is the one element builder the page
 * uses, and the rest are pure functions over its item shape. They lived at the
 * bottom of the 5,000-line page module; this is the first piece to leave it.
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

/**
 * The one element builder: a tag, optional classes, optional inner HTML.
 * The type parameter follows the variable it is assigned to, so a button stays
 * a button for the code that sets `.type` and `.disabled` on it.
 */
export function el<T extends HTMLElement = HTMLElement>(
  tag: string,
  cls?: string | null,
  html?: string | null
): T {
  const node = document.createElement(tag) as T;
  if (cls) node.className = cls;
  if (html != null) node.innerHTML = html;
  return node;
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

// ─── Icons (the design prototype's SVGs) ──────────────────────────────────

function sv(paths: string, fill?: string): string {
  return `<svg viewBox="0 0 24 24" fill="${fill || "none"}" stroke="currentColor" stroke-width="${
    fill === "currentColor" ? "0" : "2"
  }" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const icons = {
  overview: sv('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>'),
  follow: sv(
    '<path d="M12 20s-7-4.5-9-9c-1.5-3.5 1-7 4.5-7 2 0 3.5 1 4.5 2.5C13 5 14.5 4 16.5 4 20 4 22.5 7.5 21 11c-2 4.5-9 9-9 9z"/>'
  ),
  latest: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'),
  trending: sv(
    '<path d="M12 3s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3.5 2-5 .5 1.5 1.5 2 2.5 2C11 7 11 5 12 3z"/>'
  ),
  preview: sv('<path d="M8 5v14l11-7z"/>'),
  performers: sv(
    '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.8 1.2 2 2 3.5 2s2.7-.8 3.5-2"/><path d="M9 9.5h.01M15 9.5h.01"/>'
  ),
  studios: sv(
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'
  ),
  settings: sv(
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h0a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h0a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v0a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>'
  ),
  star: sv(
    '<path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2l-6.1 3.4 1.4-6.8L2.2 9.1l6.9-.8z"/>',
    "currentColor"
  ),
  ext: sv(
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
  ),
  back: sv('<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>'),
  refresh: sv('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v4h-4"/>'),
  grid: sv(
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'
  ),
  list: sv(
    '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>'
  ),
  heartFill: sv(
    '<path d="M12 20s-7-4.5-9-9c-1.5-3.5 1-7 4.5-7 2 0 3.5 1 4.5 2.5C13 5 14.5 4 16.5 4 20 4 22.5 7.5 21 11c-2 4.5-9 9-9 9z"/>',
    "currentColor"
  ),
  // Unfollow is the same heart with a slash: a glyph says "remove" faster than
  // the word, and the icon-only button saves the width.
  heartOff: sv(
    '<path d="M12 20s-7-4.5-9-9c-1.5-3.5 1-7 4.5-7 2 0 3.5 1 4.5 2.5C13 5 14.5 4 16.5 4 20 4 22.5 7.5 21 11c-2 4.5-9 9-9 9z"/><path d="M4 4l16 16" stroke-width="2.6"/>'
  ),
  // "More filters": two sliders, which reads as several adjustable options.
  filter: sv(
    '<circle cx="9" cy="7" r="2.5"/><path d="M3 7h3.5M11.5 7H21"/><circle cx="15" cy="17" r="2.5"/><path d="M3 17h9.5M17.5 17H21"/>'
  ),
  check: sv('<path d="M20 6L9 17l-5-5"/>'),
  // Two shapes for selection: the entry is "a box with a pen" (the capability),
  // select-all is an empty and a ticked box (its state). A checkbox entry reads
  // as already selected, and three ticked rows collide with the list view.
  select: sv('<rect x="3" y="3" width="18" height="18" rx="3.5"/>'),
  selectOn: sv(
    '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M7.5 12.3l3.2 3.2 5.8-6.4"/>'
  ),
  selToggle: sv(
    '<path d="M12.5 3H5.5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6.5"/><path d="M17.6 3.6l2.8 2.8L11.6 15l-3.7.9.9-3.7z"/>'
  ),
  close: sv('<path d="M4.5 4.5l15 15M19.5 4.5l-15 15"/>'),
};
