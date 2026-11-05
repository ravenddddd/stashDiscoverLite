import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DP_IMPORT_KEY,
  IMPORT_PERF_KEYS,
  IMPORT_SCENE_KEYS,
  dpImport,
  importDefaults,
  importStore,
} from "../../src/stores/import-prefs";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  dpImport.reload();
});

describe("importDefaults", () => {
  it("turns every boolean field on", () => {
    const defaults = importDefaults();
    for (const key of IMPORT_SCENE_KEYS) {
      expect(defaults.scene[key], key).toBe(true);
    }
    for (const key of IMPORT_PERF_KEYS) {
      expect(defaults.performer[key], key).toBe(true);
    }
  });

  it("defaults the three-state fields to write everything", () => {
    const { scene } = importDefaults();
    expect(scene.tags).toBe("all");
    expect(scene.studio).toBe("all");
    expect(scene.performers).toBe("all");
  });
});

describe("importStore", () => {
  it("keeps the defaults when nothing is stored", () => {
    expect(importStore()).toEqual(importDefaults());
  });

  it("lets stored booleans override the defaults", () => {
    localStorage.setItem(
      DP_IMPORT_KEY,
      JSON.stringify({ scene: { title: false }, performer: { image: false } })
    );
    dpImport.reload();
    const prefs = importStore();
    expect(prefs.scene.title).toBe(false);
    expect(prefs.scene.date).toBe(true);
    expect(prefs.performer.image).toBe(false);
    expect(prefs.performer.gender).toBe(true);
  });

  it("maps the old boolean performers field", () => {
    localStorage.setItem(
      DP_IMPORT_KEY,
      JSON.stringify({ scene: { performers: false } })
    );
    dpImport.reload();
    expect(importStore().scene.performers).toBe("none");
  });

  it("ignores an invalid tri-state", () => {
    localStorage.setItem(
      DP_IMPORT_KEY,
      JSON.stringify({ scene: { tags: "sometimes" } })
    );
    dpImport.reload();
    expect(importStore().scene.tags).toBe("all");
  });

  it("reads a corrupt record as the defaults", () => {
    localStorage.setItem(DP_IMPORT_KEY, "{not json");
    dpImport.reload();
    expect(importStore()).toEqual(importDefaults());
  });
});

describe("dpImport.set", () => {
  it("writes the patch and survives a reload", () => {
    dpImport.set("scene", { title: false, tags: "none" });
    dpImport.reload();
    expect(importStore().scene.title).toBe(false);
    expect(importStore().scene.tags).toBe("none");
  });

  it("sets performer fields", () => {
    dpImport.set("performer", { aliases: false });
    dpImport.reload();
    expect(importStore().performer.aliases).toBe(false);
  });
});

describe("dpImport.reset", () => {
  it("restores the defaults for one kind only", () => {
    dpImport.set("scene", { title: false });
    dpImport.set("performer", { image: false });

    dpImport.reset("scene");
    dpImport.reload();

    expect(importStore().scene.title).toBe(true);
    expect(importStore().performer.image).toBe(false);
  });
});
