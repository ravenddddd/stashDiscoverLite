/**
 * Scene URLs grouped the way the box presents them.
 *
 * Each URL's site carries a category with a `sort_order`; the box uses those to
 * put primary sources before distribution platforms and databases. Categories
 * are rows an instance's admins create, so the names are data: only the few
 * that StashDB taught everyone are translated, and any other name is shown as
 * the box spells it.
 */
import { t } from "@/lib/i18n";

export interface SceneUrlSite {
  name?: string | null;
  icon?: string | null;
  category?: {
    name?: string | null;
    sort_order?: number | null;
  } | null;
}

export interface SceneUrlEntry {
  url?: string | null;
  site?: SceneUrlSite | null;
}

export interface LinkItem {
  url: string;
  site: string;
  icon: string;
}

export interface LinkGroup {
  name: string;
  sort: number;
  items: LinkItem[];
}

/** The common stash-box categories, by their lower-cased name. */
const CATEGORY_KEYS: Record<string, string> = {
  "primary sources": "sdl.dialog.details.linkGroup.primary",
  "content distribution platforms": "sdl.dialog.details.linkGroup.distribution",
  "third-party databases": "sdl.dialog.details.linkGroup.database",
};

/** A category's name in the reader's language, else the box's own words. */
function categoryLabel(name: string): string {
  const key = CATEGORY_KEYS[name.trim().toLowerCase()];
  return key ? t(key) : name;
}

function hostName(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function groupSceneUrls(
  urls: readonly SceneUrlEntry[] | null | undefined,
  otherLabel: string
): LinkGroup[] {
  const groups = new Map<string, LinkGroup>();
  for (const entry of urls ?? []) {
    if (!entry?.url) continue;
    const url = String(entry.url);
    const category = entry.site?.category?.name;
    const name = category ? categoryLabel(category) : otherLabel;
    const order = entry.site?.category?.sort_order;
    const sort =
      typeof order === "number" && Number.isFinite(order)
        ? order
        : Number.MAX_SAFE_INTEGER;
    let group = groups.get(name);
    if (!group) {
      group = { name, sort, items: [] };
      groups.set(name, group);
    }
    group.sort = Math.min(group.sort, sort);
    group.items.push({
      url,
      site: entry.site?.name || hostName(url),
      icon: entry.site?.icon ?? "",
    });
  }
  return [...groups.values()].sort(
    (a, b) => a.sort - b.sort || a.name.localeCompare(b.name)
  );
}
