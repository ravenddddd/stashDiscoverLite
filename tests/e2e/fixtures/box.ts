/**
 * Synthetic stash-box responses.
 *
 * Two scenes: ABC-001 is owned locally (see fixtures/scenes.ts) and must be
 * filtered out; ABC-002 is the one the tab should render. The field sets match
 * what the plugin requests (BOX_SCENE_FIELDS / BOX_SCENE_DETAIL_FIELDS), with
 * no images so nothing is fetched over the network.
 */

const studio = { id: "studio-1", name: "Test Studio" };
const scenePerformer = {
  as: "",
  performer: {
    id: "box-performer-1",
    name: "Test Performer",
    images: [],
  },
};

export const boxSceneList = {
  count: 2,
  scenes: [
    {
      id: "box-1",
      title: "Owned Scene",
      code: "ABC-001",
      details: "",
      release_date: "2026-10-01",
      duration: 3600,
      urls: [],
      studio,
      performers: [scenePerformer],
      tags: [{ id: "tag-1", name: "Tag One" }],
      images: [],
    },
    {
      id: "box-2",
      title: "Unowned Scene",
      code: "ABC-002",
      details: "",
      release_date: "2026-10-02",
      duration: 1800,
      urls: [],
      studio,
      performers: [scenePerformer],
      tags: [],
      images: [],
    },
  ],
};

export const boxSceneDetail = {
  id: "box-2",
  title: "Unowned Scene",
  details: "",
  code: "ABC-002",
  release_date: "2026-10-02",
  production_date: "2026-10-01",
  director: "Director A",
  duration: 1800,
  urls: [],
  studio,
  performers: [
    {
      as: "",
      performer: {
        id: "box-performer-1",
        name: "Test Performer",
        gender: "FEMALE",
        images: [],
      },
    },
  ],
  tags: [],
  images: [],
};

/** `searchPerformer` / `queryPerformers` — the inline lookup's candidates. */
export const boxPerformers = [
  {
    id: "box-performer-1",
    name: "Test Performer",
    disambiguation: "",
    aliases: [],
    deleted: false,
    gender: "FEMALE",
    country: "JP",
    birth_date: "1990-01-01",
    death_date: null,
    urls: [],
    images: [],
    height: null,
    cup_size: null,
    band_size: null,
    waist_size: null,
    hip_size: null,
    career_start_year: null,
    career_end_year: null,
    ethnicity: null,
    hair_color: null,
    eye_color: null,
    tattoos: [],
    piercings: [],
    scene_count: 2,
  },
];
