// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * A folder picker over Stash's own `directory` query.
 *
 * The list is what the Stash process can see — which is exactly the question
 * the import path mapping is about: a folder the downloader wrote to has to
 * exist under *some* name on this side. Stash's own settings browse folders
 * with the same query.
 */
import { callGQL } from "@/api/stash";
import { t } from "@/lib/i18n";
import {
  Button,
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

const QUERY =
  "query($path:String){directory(path:$path){path parent directories}}";

export function PathPicker(props: {
  /** The folder to open at; empty starts at the root. */
  start: string;
  onPick(path: string): void;
  onClose(): void;
}): unknown {
  const [current, setCurrent] = React.useState(props.start || "/");
  const [listing, setListing] = React.useState<Listing | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    setListing(null);
    setFailed(false);
    callGQL<{ directory: Listing }>(QUERY, { path: current })
      .then((data: { directory?: Listing } | null | undefined) => {
        if (live) setListing(data?.directory ?? null);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [current]);

  return (
    <Modal show onHide={props.onClose} centered className="sdl-path-picker">
      <ModalHeader closeButton closeLabel={t("dp.pick.close")}>
        <ModalTitle>{t("dp.pick.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-path-current">{current}</div>
        {failed ? (
          <div className="sdl-path-error">{t("dp.pick.error")}</div>
        ) : !listing ? (
          <Spinner animation="border" size="sm" role="status" />
        ) : (
          <ul className="sdl-path-list">
            {listing.parent ? (
              <li>
                <Button
                  variant="link"
                  onClick={() => setCurrent(listing.parent as string)}
                >
                  {t("dp.pick.up")}
                </Button>
              </li>
            ) : null}
            {listing.directories.map((directory) => (
              <li key={directory}>
                <Button variant="link" onClick={() => setCurrent(directory)}>
                  {directory}
                </Button>
              </li>
            ))}
            {!listing.directories.length ? (
              <li className="sdl-path-empty">{t("dp.pick.empty")}</li>
            ) : null}
          </ul>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.pick.cancel")}
        </Button>
        <Button variant="primary" onClick={() => props.onPick(current)}>
          {t("dp.pick.choose")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
