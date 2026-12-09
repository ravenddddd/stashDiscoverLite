// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The scan and generate options, read-only.
 *
 * An import scans the downloaded file and, when the reader asked for it, runs
 * Stash's generate step; both use the defaults saved in Stash's own task
 * settings. The native dialog cannot be opened from a plugin, so these show
 * the effective values with Stash's own labels — an unset scan option answers
 * with Stash's default (covers on, the rest off), which is what the import
 * actually sends.
 *
 * Not an editor: those settings belong to Stash, and a second writer here
 * would drift the moment either side changed.
 */
import { callGQL } from "@/api/stash";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
  Table,
} from "@/native/stash";
import { React } from "@/ui/react";

interface OptionRow {
  flag: string;
  /** Stash's own message id, so the label matches its task settings. */
  key: string;
  /** Stash's default when the option was never saved. */
  fallbackOn?: boolean;
}

const SCAN_ROWS: OptionRow[] = [
  {
    flag: "scanGenerateCovers",
    key: "config.tasks.generate_video_covers_during_scan",
    fallbackOn: true,
  },
  {
    flag: "scanGeneratePreviews",
    key: "config.tasks.generate_video_previews_during_scan",
  },
  {
    flag: "scanGenerateImagePreviews",
    key: "config.tasks.generate_previews_during_scan",
  },
  {
    flag: "scanGenerateSprites",
    key: "config.tasks.generate_sprites_during_scan",
  },
  {
    flag: "scanGeneratePhashes",
    key: "config.tasks.generate_phashes_during_scan",
  },
  {
    flag: "scanGenerateThumbnails",
    key: "config.tasks.generate_thumbnails_during_scan",
  },
  {
    flag: "scanGenerateImagePhashes",
    key: "config.tasks.generate_image_phashes_during_scan",
  },
  {
    flag: "scanGenerateClipPreviews",
    key: "config.tasks.generate_clip_previews_during_scan",
  },
  {
    flag: "rescan",
    key: "config.tasks.rescan",
  },
];

const GENERATE_ROWS: OptionRow[] = [
  {
    flag: "covers",
    key: "dialogs.scene_gen.covers",
    fallbackOn: true,
  },
  {
    flag: "sprites",
    key: "dialogs.scene_gen.sprites",
    fallbackOn: true,
  },
  {
    flag: "previews",
    key: "dialogs.scene_gen.video_previews",
    fallbackOn: true,
  },
  {
    flag: "imagePreviews",
    key: "dialogs.scene_gen.image_previews",
  },
  {
    flag: "phashes",
    key: "dialogs.scene_gen.phash",
    fallbackOn: true,
  },
  {
    flag: "imagePhashes",
    key: "dialogs.scene_gen.image_phash",
  },
  {
    flag: "imageThumbnails",
    key: "dialogs.scene_gen.image_thumbnails",
  },
  {
    flag: "clipPreviews",
    key: "dialogs.scene_gen.clip_previews",
  },
  {
    flag: "markers",
    key: "dialogs.scene_gen.markers",
    fallbackOn: true,
  },
  {
    flag: "markerImagePreviews",
    key: "dialogs.scene_gen.marker_image_previews",
  },
  {
    flag: "markerScreenshots",
    key: "dialogs.scene_gen.marker_screenshots",
  },
  {
    flag: "transcodes",
    key: "dialogs.scene_gen.transcodes",
  },
  {
    flag: "interactiveHeatmapsSpeeds",
    key: "dialogs.scene_gen.interactive_heatmap_speed",
  },
];

type Kind = "scan" | "generate";

function rowsOf(kind: Kind): OptionRow[] {
  return kind === "scan" ? SCAN_ROWS : GENERATE_ROWS;
}

/**
 * The flags `defaults.<kind>` exposes.
 *
 * `GenerateMetadataOptions` has no `imagePhashes` field even though the
 * generate input does, so asking for it fails the whole query. The UI map is
 * untyped and still carries it when saved.
 */
const DEFAULTS_OMIT: Partial<Record<Kind, readonly string[]>> = {
  generate: ["imagePhashes"],
};

function readQuery(kind: Kind): string {
  const omitted = new Set(DEFAULTS_OMIT[kind] ?? []);
  const flags = rowsOf(kind)
    .map((row) => row.flag)
    .filter((flag) => !omitted.has(flag))
    .join(" ");
  // `ui.taskDefaults` is what Stash's task page shows and saves; `defaults` is
  // its older layer, read only when the UI never saved one.
  return `query{configuration{ui defaults{${kind}{${flags}}}}}`;
}

interface Loaded {
  /** The effective answer per flag: Stash's default fills an unset one. */
  values: Record<string, boolean>;
}

/** Reads the saved options and answers what an import would send. */
async function readOptions(kind: Kind): Promise<Loaded> {
  const data = await callGQL<{
    configuration?: {
      ui?: {
        taskDefaults?: Record<
          string,
          Record<string, boolean | null> | null
        > | null;
      } | null;
      defaults?: Record<string, Record<string, boolean | null> | null>;
    };
  }>(readQuery(kind));
  const configuration = data?.configuration ?? {};
  const saved =
    configuration.ui?.taskDefaults?.[kind] ??
    configuration.defaults?.[kind] ??
    null;
  const values: Record<string, boolean> = {};
  for (const row of rowsOf(kind)) {
    if (saved == null) {
      // Nothing saved: Stash's own dialog defaults answer (covers on for a
      // scan; its five-generate set for generate).
      values[row.flag] = row.fallbackOn === true;
      continue;
    }
    const savedValue = saved[row.flag];
    // A saved scan option that omits a flag still answers Stash's per-flag
    // default (`scanGenerateCovers ?? true`, the rest `?? false`).
    values[row.flag] =
      savedValue === true ||
      (savedValue == null && kind === "scan" && row.fallbackOn === true);
  }
  return { values };
}

function MediaOptionsDialog(props: { kind: Kind; onClose(): void }): unknown {
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const [failed, setFailed] = React.useState(false);
  const rows = rowsOf(props.kind);
  const yes = tn("true");
  const no = tn("false");
  const task = tn(props.kind === "scan" ? "actions.scan" : "actions.generate");

  const load = React.useCallback((): void => {
    setFailed(false);
    setLoaded(null);
    readOptions(props.kind)
      .then(setLoaded)
      .catch(() => setFailed(true));
  }, [props.kind]);

  React.useEffect(() => {
    load();
  }, [load]);

  return (
    <Modal show onHide={props.onClose} size="lg" centered keyboard>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>
          {t(
            props.kind === "scan"
              ? "sdl.settings.scan.autoScan.title"
              : "sdl.settings.scan.generate.title"
          )}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        {failed ? (
          <div className="sdl-identify-error">
            {t("sdl.settings.scan.options.loadFailed", { task })}
            <Button size="sm" variant="secondary" onClick={load}>
              {t("sdl.state.retry")}
            </Button>
          </div>
        ) : !loaded ? (
          <Spinner animation="border" size="sm" role="status" />
        ) : (
          <Table
            responsive
            size="sm"
            className="sdl-identify-table sdl-media-options-table"
          >
            <thead>
              <tr>
                <th>{t("sdl.settings.scan.options.option")}</th>
                <th>{t("sdl.settings.scan.options.value")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.flag}>
                  <td>{tn(row.key)}</td>
                  <td className="sdl-identify-value">
                    {loaded.values[row.flag] ? yes : no}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </ModalBody>
      <ModalFooter className="sdl-identify-footer">
        <span>
          {t("sdl.settings.scan.options.note", {
            task,
            settings: tn("settings"),
            tasks: tn("config.categories.tasks"),
          })}
        </span>
      </ModalFooter>
    </Modal>
  );
}

function OptionsSetting(props: { kind: Kind }): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("sdl.settings.general.view")}
      </Button>
      {open ? (
        <MediaOptionsDialog kind={props.kind} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

export function ScanOptionsSetting(): unknown {
  return <OptionsSetting kind="scan" />;
}

export function GenerateOptionsSetting(): unknown {
  return <OptionsSetting kind="generate" />;
}
