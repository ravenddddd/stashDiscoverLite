/**
 * The shapes a stash-box speaks in.
 *
 * These are the plugin's own view of a scene and a performer, not Stash's: a
 * box scene arrives from the box's GraphQL API and is read by the card, the
 * table and the modal.
 */

export interface BoxSceneImage {
  url: string;
}

export interface BoxSiteCategory {
  name: string;
  sort_order: number;
}

export interface BoxSite {
  name: string;
  icon?: string | null;
  category?: BoxSiteCategory | null;
}

export interface BoxSceneUrl {
  url: string;
  site: BoxSite;
}

export interface BoxScene {
  id: string;
  title: string;
  code: string;
  details: string;
  release_date: string;
  production_date?: string;
  director?: string;
  duration: number;
  urls: BoxSceneUrl[];
  studio: { id: string; name: string } | null;
  performers: Array<{
    as: string;
    performer: {
      id: string;
      name: string;
      gender?: string | null;
      birth_date?: string | null;
      country?: string | null;
      images: BoxSceneImage[];
    };
  }>;
  tags: Array<{ id: string; name: string }>;
  images: BoxSceneImage[];
}

export interface BoxScenePage {
  count: number;
  scenes: BoxScene[];
  hasMore: boolean;
}

export interface BoxPerformer {
  id: string | number;
  name: string;
  gender: "FEMALE" | "MALE" | null;
  birth_date: string | null;
  images: Array<{ url: string }>;
  scene_count: number;
}

export interface BoxPerformerPage {
  count: number;
  performers: BoxPerformer[];
}
