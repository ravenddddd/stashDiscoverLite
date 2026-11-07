import type { Page } from "@playwright/test";

const PLUGIN_ID = "stashDiscover-ravend";
export const BOX = "https://stashdb.org/graphql";
/** The fixture performer's stash id; catalog rows must link to it. */
export const STASH_ID = "00000000-0000-4000-8000-000000000001";

/**
 * The tab reads only the shadow catalog, so a behavioural spec has to put rows
 * there first. These helpers go through the plugin's real store operation —
 * the same path the sync uses.
 */
async function store(page: Page, op: string, payload: unknown): Promise<void> {
  await page.request.post("/graphql", {
    data: {
      query:
        "mutation($id:ID!,$a:Map!){runPluginOperation(plugin_id:$id,args:$a)}",
      variables: { id: PLUGIN_ID, a: { mode: "store", op, payload } },
    },
  });
}

export interface SeedScene {
  id: string;
  code: string;
  title: string;
  release_date: string;
  production_date?: string;
  director?: string;
  duration: number;
  details?: string;
  urls?: Array<{
    url: string;
    site?: string;
    icon?: string;
    category?: string;
    category_order?: number;
  }>;
  studio?: { id: string; name: string } | null;
  performers?: Array<{
    id: string;
    name: string;
    image?: string;
    gender?: string;
    birth_date?: string;
    country?: string;
  }>;
  tags?: Array<{ id: string; name: string }>;
  images?: string[];
}

export async function seedCatalog(
  page: Page,
  scenes: SeedScene[],
  endpoint = BOX
): Promise<void> {
  await store(page, "catalog.upsert", {
    endpoint,
    scenes: scenes.map((scene) => ({
      ...scene,
      studio: scene.studio ?? null,
      details: scene.details ?? "",
      production_date: scene.production_date ?? "",
      director: scene.director ?? "",
      images: scene.images ?? [],
      urls: (scene.urls ?? []).map((url) => ({
        url: url.url,
        site: url.site ?? "",
        icon: url.icon ?? "",
        category: url.category ?? "",
        category_order: url.category_order ?? 0,
      })),
      tags: scene.tags ?? [],
      performers: (scene.performers ?? []).map((performer) => ({
        ...performer,
        image: performer.image ?? "",
        gender: performer.gender ?? "",
        birth_date: performer.birth_date ?? "",
        country: performer.country ?? "",
      })),
    })),
  });
}

export async function replaceOwned(page: Page, keys: string[]): Promise<void> {
  await store(page, "catalog.replace_owned", { keys });
}

/**
 * Removes only the rows a spec seeded. Never clears the whole catalog: the
 * database belongs to the instance and holds whatever the user has synced.
 */
export async function removeCatalogScenes(
  page: Page,
  ids: string[],
  endpoint = BOX
): Promise<void> {
  await store(page, "catalog.remove", { endpoint, scenes: ids });
}
