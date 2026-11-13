// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * A folder picker for the Stash side of a scan path mapping.
 *
 * The list is what the Stash process can see — which is exactly the question
 * the mapping is about: a folder the downloader wrote to has to exist under
 * *some* name on this side. Only folders under a library path with videos
 * enabled are offered, because a folder outside those cannot be scanned at
 * all; picking one would only produce a mapping that fails its own probe.
 *
 * Stash's `FolderSelect` is not on `PluginApi`, so the markup mirrors it
 * (`folder-list`, `folder-list-item`, link buttons) and reuses its classes
 * from Stash's stylesheet, which is what makes it look native.
 */
import { callGQL } from "@/api/stash";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";

interface Listing {
  path: string;
  parent: string | null;
  directories: string[];
}

interface StashPath {
  path?: string | null;
  excludeVideo?: boolean | null;
}

const ROOTS_QUERY = "query{configuration{general{stashes{path excludeVideo}}}}";
const LISTING_QUERY =
  "query($path:String){directory(path:$path){path parent directories}}";

/** A path without its trailing separators; what comparisons use. */
function trimmed(path: string | null | undefined): string {
  return String(path ?? "").replace(/[\\/]+$/, "");
}

/** Whether `path` is one of `roots` or lives under one. */
function inside(path: string, roots: readonly string[]): boolean {
  const value = trimmed(path);
  if (!value) return false;
  return roots.some(
    (root) =>
      value === root ||
      value.startsWith(root + "/") ||
      value.startsWith(root + "\\")
  );
}

/** A word from Stash's catalog, or ours as the fallback. */
function nativeWord(id: string, fallback: string): string {
  const text = tn(id);
  return text && text !== id ? text : fallback;
}

export function PathPicker(props: {
  /** The folder to open at, when it is inside a library path. */
  start: string;
  onPick(path: string): void;
  onClose(): void;
}): unknown {
  const [roots, setRoots] = React.useState<string[] | null>(null);
  const [current, setCurrent] = React.useState("");
  const [draft, setDraft] = React.useState("");
  const [listing, setListing] = React.useState<Listing | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    callGQL<{
      configuration?: {
        general?: { stashes?: StashPath[] | null } | null;
      } | null;
    }>(ROOTS_QUERY)
      .then((data) => {
        const stashes = data?.configuration?.general?.stashes ?? [];
        const list = stashes
          .filter((item) => item?.excludeVideo !== true)
          .map((item) => trimmed(item?.path))
          .filter(Boolean);
        if (!live) return;
        setRoots(list);
        const start = trimmed(props.start);
        const open = inside(start, list) ? start : (list[0] ?? "");
        setCurrent(open);
        setDraft(open);
      })
      .catch(() => {
        if (live) setRoots([]);
      });
    return () => {
      live = false;
    };
  }, [props.start]);

  // The input is typed into, so the query trails the typing by a moment,
  // the same way Stash's own folder browser does it.
  React.useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(trimmed(draft)), 100);
    return () => window.clearTimeout(timer);
  }, [draft]);

  React.useEffect(() => {
    if (!current) return;
    let live = true;
    setListing(null);
    setFailed(false);
    callGQL<{ directory?: Listing | null }>(LISTING_QUERY, { path: current })
      .then((data: { directory?: Listing | null } | null | undefined) => {
        if (live) setListing(data?.directory ?? null);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [current]);

  const parent = listing?.parent ?? null;
  const canGoUp = Boolean(
    parent && roots && inside(parent, roots) && trimmed(parent) !== current
  );
  // A typed path outside a video-enabled library could never be scanned.
  const outside = Boolean(roots?.length && current && !inside(current, roots));

  return (
    <Modal show onHide={props.onClose} centered className="sdl-path-picker">
      <ModalHeader closeButton closeLabel={t("dp.pick.close")}>
        <ModalTitle>{t("dp.pick.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {roots === null ? (
          <Spinner animation="border" size="sm" role="status" />
        ) : !roots.length ? (
          <div className="sdl-path-error">{t("dp.pick.noRoots")}</div>
        ) : (
          <>
            <FormControl
              className="btn-secondary sdl-path-input"
              placeholder={nativeWord(
                "setup.folder.file_path",
                t("dp.pick.path")
              )}
              value={draft}
              spellCheck={false}
              onChange={(event: Event) =>
                setDraft((event.target as HTMLInputElement).value)
              }
            />
            {roots.length > 1 ? (
              <div className="sdl-path-roots">
                {roots.map((root) => (
                  <Button
                    key={root}
                    size="sm"
                    variant={inside(current, [root]) ? "primary" : "secondary"}
                    onClick={() => setDraft(root)}
                  >
                    {root}
                  </Button>
                ))}
              </div>
            ) : null}
            {outside ? (
              <div className="sdl-path-error">{t("dp.pick.outside")}</div>
            ) : failed ? (
              <div className="sdl-path-error">{t("dp.pick.error")}</div>
            ) : !listing ? (
              <Spinner animation="border" size="sm" role="status" />
            ) : (
              <ul className="folder-list">
                {canGoUp ? (
                  <li className="folder-list-parent folder-list-item">
                    <Button
                      variant="link"
                      onClick={() => setDraft(trimmed(parent))}
                    >
                      <span>
                        {nativeWord("setup.folder.up_dir", t("dp.pick.up"))}
                      </span>
                    </Button>
                  </li>
                ) : null}
                {listing.directories.map((directory) => (
                  <li key={directory} className="folder-list-item">
                    <Button
                      variant="link"
                      onClick={() => setDraft(trimmed(directory))}
                    >
                      <span>{directory}</span>
                    </Button>
                  </li>
                ))}
                {!listing.directories.length ? (
                  <li className="folder-list-item sdl-path-empty">
                    {t("dp.pick.empty")}
                  </li>
                ) : null}
              </ul>
            )}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        {/* An empty pick clears the mapping: a folder that was moved or
            unmounted should be removable without editing the plugin config. */}
        <Button variant="secondary" onClick={() => props.onPick("")}>
          {t("dp.pick.clear")}
        </Button>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.pick.cancel")}
        </Button>
        <Button
          variant="success"
          disabled={!current || outside}
          onClick={() => props.onPick(current)}
        >
          {t("dp.pick.choose")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
