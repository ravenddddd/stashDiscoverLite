/**
 * The defaults for "add to library".
 *
 * What gets written when a scene or performer is imported is a small set of
 * field switches. They are stored globally, for the same reason the ignore
 * records are: a `SDR:dp:<host>:` key is deleted by the refresh path, and these
 * are a preference the user set by hand.
 *
 * Only the defaults live here. A checkbox changed inside the import dialog does
 * not write back — one misclick would otherwise become a permanent default the
 * user cannot explain.
 */

import { storeBridge } from "./server-store";

export type TriState = "all" | "existing" | "none";

export const DP_IMPORT_KEY = "SDR:dp:import.v1";

export const IMPORT_SCENE_KEYS = [
  "title",
  "date",
  "details",
  "director",
  "cover",
  "urlsWeb",
  "urlsSrc",
] as const;

// `tags`, `studio` and `performers` are tri-state rather than booleans, so they
// are not in this list.
export const IMPORT_PERF_KEYS = [
  "gender",
  "birthdate",
  "death_date",
  "country",
  "ethnicity",
  "hair_color",
  "eye_color",
  "height_cm",
  "measurements",
  "career_length",
  "tattoos",
  "piercings",
  "aliases",
  "urls",
  "image",
] as const;

export interface ImportPrefs {
  scene: Record<string, boolean | TriState>;
  performer: Record<string, boolean>;
}

let memo: ImportPrefs | null = null;

export function importDefaults(): ImportPrefs {
  const scene: Record<string, boolean | TriState> = {};
  for (const key of IMPORT_SCENE_KEYS) scene[key] = true;
  scene.tags = "all";
  scene.studio = "all";
  // A performer is tri-state: write a new record, only link the ones that
  // already exist, or skip them. "Only link" is what avoids same-name
  // duplicates, the most common complaint about importing.
  scene.performers = "all";

  const performer: Record<string, boolean> = {};
  for (const key of IMPORT_PERF_KEYS) performer[key] = true;

  return { scene, performer };
}

function isTriState(value: unknown): value is TriState {
  return value === "all" || value === "existing" || value === "none";
}

/** The stored defaults, with anything unreadable falling back per field. */
export function importStore(): ImportPrefs {
  if (memo) return memo;

  const prefs = importDefaults();
  try {
    const raw = localStorage.getItem(DP_IMPORT_KEY);
    const stored = raw ? (JSON.parse(raw) as ImportPrefs | null) : null;
    if (stored && typeof stored === "object") {
      for (const key of IMPORT_SCENE_KEYS) {
        const value = stored.scene?.[key];
        if (typeof value === "boolean") prefs.scene[key] = value;
      }
      for (const key of ["tags", "studio"] as const) {
        const value = stored.scene?.[key];
        if (isTriState(value)) prefs.scene[key] = value;
      }
      // Older versions stored performers as a boolean: true meant "write all",
      // false meant "write none". Read it once, then it is stored tri-state.
      const performers = stored.scene?.performers;
      if (performers === true) prefs.scene.performers = "all";
      else if (performers === false) prefs.scene.performers = "none";
      else if (isTriState(performers)) prefs.scene.performers = performers;

      for (const key of IMPORT_PERF_KEYS) {
        const value = stored.performer?.[key];
        if (typeof value === "boolean") prefs.performer[key] = value;
      }
    }
  } catch (error) {
    console.warn(
      "[SDR] import prefs unreadable:",
      (error as Error)?.message || error
    );
  }

  memo = prefs;
  return prefs;
}

export function importWrite(): { ok: boolean; error?: string } {
  const raw = JSON.stringify(importStore());
  try {
    localStorage.setItem(DP_IMPORT_KEY, raw);
    storeBridge.importPrefs(raw);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error as Error)?.name || String(error) };
  }
}

/** The store's public surface, mirrored to the discover page. */
export const dpImport = {
  defaults: importDefaults,
  scene: () => importStore().scene,
  performer: () => importStore().performer,
  sceneKeys: IMPORT_SCENE_KEYS,
  perfKeys: IMPORT_PERF_KEYS,
  get: () => importStore(),

  /** `kind` is "scene" or "performer"; `patch` maps a field to its new value. */
  set(kind: "scene" | "performer", patch: Record<string, boolean | TriState>) {
    const bag = importStore()[kind === "performer" ? "performer" : "scene"];
    for (const key of Object.keys(patch ?? {})) {
      const value = patch[key];
      if (value !== undefined) bag[key] = value;
    }
    return importWrite();
  },

  reset(kind: "scene" | "performer") {
    const defaults = importDefaults();
    if (kind === "performer") importStore().performer = defaults.performer;
    else importStore().scene = defaults.scene;
    return importWrite();
  },

  reload() {
    memo = null;
    return importStore();
  },
};
