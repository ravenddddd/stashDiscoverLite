/**
 * Synthetic performers for the end-to-end tests.
 *
 * The shape mirrors what Stash's own `FindPerformer` query selects — every key
 * is present, with neutral values. `id` "2" is the no-`stash_ids` case, which
 * makes the plugin render its "no stash-box ID" panel.
 *
 * Nothing here comes from a real library.
 */

export const performer = {
  id: "1",
  name: "Test Performer",
  disambiguation: "",
  urls: [],
  gender: "FEMALE",
  birthdate: "1990-01-01",
  ethnicity: "",
  country: "JP",
  eye_color: "",
  height_cm: 160,
  measurements: "",
  fake_tits: "",
  penis_length: null,
  circumcised: null,
  career_start: null,
  career_end: null,
  tattoos: "",
  piercings: "",
  alias_list: [],
  favorite: false,
  ignore_auto_tag: false,
  image_path: null,
  scene_count: 0,
  image_count: 0,
  gallery_count: 0,
  group_count: 0,
  performer_count: 0,
  o_counter: 0,
  tags: [],
  stash_ids: [
    {
      stash_id: "00000000-0000-4000-8000-000000000001",
      endpoint: "https://stashdb.org/graphql",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  rating100: null,
  details: "",
  death_date: null,
  hair_color: "",
  weight: null,
  custom_fields: {},
  __typename: "Performer",
};

export const performerWithoutIds = {
  ...performer,
  id: "2",
  name: "Test Performer No Links",
  stash_ids: [],
};

export const performersIndex = {
  count: 2,
  performers: [performer, performerWithoutIds],
};
