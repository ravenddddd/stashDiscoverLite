// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Importing a source-only entity into the library.
 *
 * The state lives on the local record, so a box-only performer, studio or tag
 * cannot be subscribed or ignored until it has one. This is the quick way to
 * give it one: create with the source's name, image and fields, linked by the
 * stash id that made the page reachable in the first place.
 *
 * The button is deliberate about two things:
 *
 * - **It checks first.** A record may have appeared since the page loaded (or
 *   under another name); the same lookup the page used answers, and a hit
 *   simply refreshes the page instead of creating a duplicate.
 * - **It forgets the cached miss.** The page's lookup remembered "not in the
 *   library"; after a create that answer is wrong, and without forgetting it
 *   the refreshed page would still show the source's copy.
 *
 * One click, no dialog: the import copies what the source says and nothing the
 * reader must decide. Fields can be edited in Stash afterwards, which is what
 * the "open in Stash" button is for.
 */
import { createEntity, type CreateKind } from "@/api/entity-create";
import { lookupPerformers } from "@/data/performer-links";
import { lookupStudios } from "@/data/studio-links";
import { lookupTags } from "@/data/tag-links";
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import { pageActions } from "../../discover/context";
import { forgetPerformerLink } from "@/data/performer-links";
import { forgetStudioLink } from "@/data/studio-links";
import { forgetTagLink } from "@/data/tag-links";
import { importInput } from "./import-input";

/** The page's own lookup, so "already there" is judged the way the page judges it. */
async function existingId(
  kind: CreateKind,
  endpoint: string,
  stashId: string
): Promise<string | null> {
  if (kind === "performer") {
    const found = (await lookupPerformers(endpoint, [stashId])).get(stashId);
    return found ? String(found.id) : null;
  }
  if (kind === "studio") {
    const found = (await lookupStudios(endpoint, [stashId])).get(stashId);
    return found ? String(found.id) : null;
  }
  const found = (await lookupTags(endpoint, [stashId])).get(stashId);
  return found ? String(found.id) : null;
}

function forget(kind: CreateKind, endpoint: string, stashId: string): void {
  if (kind === "performer") forgetPerformerLink(endpoint, stashId);
  else if (kind === "studio") forgetStudioLink(endpoint, stashId);
  else forgetTagLink(endpoint, stashId);
}

export function ImportEntityButton(props: {
  kind: CreateKind;
  endpoint: string;
  stashId: string;
  /** The source's profile, which the create input is built from. */
  profile: Record<string, unknown>;
  /** The page re-reads the entity, which now has a local record. */
  onImported(localId: string): void;
}): unknown {
  const [busy, setBusy] = React.useState(false);

  const run = (): void => {
    if (busy) return;
    setBusy(true);
    void (async () => {
      try {
        const found = await existingId(
          props.kind,
          props.endpoint,
          props.stashId
        );
        if (found) {
          pageActions().toast(t("entity.importExists"));
          forget(props.kind, props.endpoint, props.stashId);
          props.onImported(found);
          return;
        }

        const id = await createEntity(
          props.kind,
          importInput(props.kind, props.profile, props.endpoint, props.stashId)
        );
        forget(props.kind, props.endpoint, props.stashId);
        pageActions().toast(t("entity.imported"));
        props.onImported(id);
      } catch (error) {
        const message = String((error as Error)?.message ?? error);
        pageActions().toast(message, { variant: "danger" });
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <Button
      variant="primary"
      className="sdl-import"
      disabled={busy}
      onClick={run}
    >
      {t("entity.import")}
    </Button>
  );
}
