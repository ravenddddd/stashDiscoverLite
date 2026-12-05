// @vitest-environment jsdom
/**
 * The scan and generate option dialogs: read-only views of the task settings
 * an import uses, with Stash's own labels and the effective answer for an
 * option that was never saved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  callGQL: vi.fn(
    (..._args: unknown[]): Promise<Record<string, unknown>> =>
      Promise.resolve({})
  ),
}));
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => api.callGQL(...args),
}));

import {
  GenerateOptionsSetting,
  ScanOptionsSetting,
} from "@/features/settings/import/media-options";

async function settle(turns = 8): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

async function mount(setting: unknown): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(setting as never)).container;
    await settle(6);
  });
  const open = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "View…"
  );
  await act(async () => {
    (open as HTMLButtonElement).click();
    await settle();
  });
  return container;
}

function rows(): HTMLTableRowElement[] {
  return [
    ...document.querySelectorAll<HTMLTableRowElement>(
      ".modal.show .sdl-identify-table tbody tr"
    ),
  ];
}

function read(index: number): [string, string] {
  const cells = rows()[index]?.querySelectorAll("td") ?? [];
  return [cells[0]?.textContent ?? "", cells[1]?.textContent ?? ""];
}

/**
 * Stash's catalogs, as the bridge would hand them over. Only the ids these
 * dialogs ask for are here; the labels are Stash's own English.
 */
const NATIVE: Record<string, string> = {
  settings: "Settings",
  "config.categories.tasks": "Tasks",
  "config.tasks.generate_video_covers_during_scan": "Generate scene covers",
  "config.tasks.generate_video_previews_during_scan": "Generate previews",
  "config.tasks.generate_previews_during_scan":
    "Generate animated image previews",
  "config.tasks.generate_sprites_during_scan": "Generate scrubber sprites",
  "config.tasks.generate_phashes_during_scan":
    "Generate video perceptual hashes",
  "config.tasks.generate_thumbnails_during_scan":
    "Generate thumbnails for images",
  "config.tasks.generate_image_phashes_during_scan":
    "Generate image perceptual hashes",
  "config.tasks.generate_clip_previews_during_scan":
    "Generate previews for image clips",
  "config.tasks.rescan": "Rescan files",
  "dialogs.scene_gen.covers": "Scene covers",
  "dialogs.scene_gen.sprites": "Scene scrubber sprites",
  "dialogs.scene_gen.video_previews": "Previews",
  "dialogs.scene_gen.image_previews": "Animated image previews",
  "dialogs.scene_gen.phash": "Video perceptual hashes",
  "dialogs.scene_gen.image_phash": "Image perceptual hashes",
  "dialogs.scene_gen.image_thumbnails": "Image thumbnails",
  "dialogs.scene_gen.clip_previews": "Image clip previews",
  "dialogs.scene_gen.markers": "Marker previews",
  "dialogs.scene_gen.marker_image_previews": "Marker animated image previews",
  "dialogs.scene_gen.marker_screenshots": "Marker screenshots",
  "dialogs.scene_gen.transcodes": "Transcodes",
  "dialogs.scene_gen.interactive_heatmap_speed":
    "Generate heatmaps and speeds for interactive scenes",
  true: "Yes",
  false: "No",
  "actions.scan": "Scan",
  "actions.generate": "Generate",
};

beforeEach(() => {
  setLocale("");
  installReactDom();
  setNativeFormatter(({ id }) => NATIVE[id] ?? id);
  api.callGQL.mockReset();
  api.callGQL.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  setNativeFormatter(null);
});

describe("the scan options dialog", () => {
  it("shows the effective values, with Stash's defaults filling an unset one", async () => {
    await mount(ScanOptionsSetting);

    // Nothing saved: covers answer yes, the rest no.
    expect(read(0)).toEqual(["Generate scene covers", "Yes"]);
    expect(read(1)).toEqual(["Generate previews", "No"]);
    expect(read(8)).toEqual(["Rescan files", "No"]);
    expect(rows()).toHaveLength(9);
  });

  it("reads a saved answer instead of the default", async () => {
    api.callGQL.mockResolvedValue({
      configuration: {
        defaults: {
          scan: { scanGenerateCovers: false, scanGenerateSprites: true },
        },
      },
    });
    await mount(ScanOptionsSetting);

    expect(read(0)).toEqual(["Generate scene covers", "No"]);
    expect(read(3)).toEqual(["Generate scrubber sprites", "Yes"]);
  });

  it("prefers the UI task defaults over the older layer", async () => {
    api.callGQL.mockResolvedValue({
      configuration: {
        ui: {
          taskDefaults: {
            scan: { scanGenerateCovers: false, scanGeneratePhashes: true },
          },
        },
        defaults: { scan: { scanGenerateCovers: true } },
      },
    });
    await mount(ScanOptionsSetting);

    expect(read(0)).toEqual(["Generate scene covers", "No"]);
    expect(read(4)).toEqual(["Generate video perceptual hashes", "Yes"]);
  });

  it("says where the settings are changed", async () => {
    await mount(ScanOptionsSetting);
    expect(document.querySelector(".modal-footer")?.textContent).toContain(
      "Settings → Tasks → Scan"
    );
  });
});

describe("the generate options dialog", () => {
  it("shows Stash's own starting set when nothing was saved", async () => {
    await mount(GenerateOptionsSetting);

    expect(rows()).toHaveLength(13);
    expect(read(0)).toEqual(["Scene covers", "Yes"]);
    expect(read(1)).toEqual(["Scene scrubber sprites", "Yes"]);
    expect(read(2)).toEqual(["Previews", "Yes"]);
    expect(read(11)).toEqual(["Transcodes", "No"]);
  });

  it("reads the UI task defaults, not Stash's starting set", async () => {
    api.callGQL.mockResolvedValue({
      configuration: {
        ui: {
          taskDefaults: {
            generate: { previews: true, sprites: false },
          },
        },
      },
    });
    await mount(GenerateOptionsSetting);
    expect(read(1)).toEqual(["Scene scrubber sprites", "No"]);
    expect(read(2)).toEqual(["Previews", "Yes"]);
    // A flag the saved object omits is off, not the starting set's on.
    expect(read(0)).toEqual(["Scene covers", "No"]);
  });

  it("reads imagePhashes from the UI map, not the options type", async () => {
    api.callGQL.mockResolvedValue({
      configuration: {
        ui: {
          taskDefaults: { generate: { imagePhashes: true } },
        },
      },
    });
    await mount(GenerateOptionsSetting);
    expect(read(5)).toEqual(["Image perceptual hashes", "Yes"]);
    // `GenerateMetadataOptions` has no imagePhashes field; asking for it in
    // the defaults section fails the whole query.
    const query = String(api.callGQL.mock.calls[0]?.[0] ?? "");
    expect(query).not.toMatch(/defaults\{generate\{[^}]*imagePhashes/);
  });
});
