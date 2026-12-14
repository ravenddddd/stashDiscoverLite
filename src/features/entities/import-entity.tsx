/**
 * Importing a source-only entity into the library.
 *
 * The backend importer owns the create input and the parent studio, so this
 * button only asks it to resolve one source entity: found by link, linked
 * from a name/alias match, or created. A creation collision or an ambiguous
 * match comes back as the importer's own warning, worded like the Downloads
 * page words the same reasons.
 *
 * The one cached answer the page keeps — "this box record is not linked" —
 * is forgotten once the id comes back; the page then looks the entity up
 * again and finds the local record.
 */
import { importEntity, type ImportWarning } from "@/api/entity-import";
import { forgetPerformerLink } from "@/data/performer-links";
import { forgetStudioLink } from "@/data/studio-links";
import { forgetTagLink } from "@/data/tag-links";
import { ENTITY_KIND_KEYS, type EntityKind } from "@/data/entity-kind";
import { invalidateLocalMemos } from "@/features/core/data/source";
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import { pageActions } from "@/features/core/context";

const WARNING_REASONS: Record<string, string> = {
  alias_collision: "sdl.downloads.conflict.warning.aliasCollision",
  ambiguous_alias: "sdl.downloads.conflict.warning.ambiguousAlias",
  ambiguous_name: "sdl.downloads.conflict.warning.ambiguousName",
  duplicate_alias: "sdl.downloads.conflict.warning.duplicateAlias",
  name_exists: "sdl.downloads.conflict.warning.nameExists",
};

/** The kind's name in the reader's language (Stash's own labels). */
function kindWord(kind: string): string {
  return kind === "performer" || kind === "studio" || kind === "tag"
    ? t(ENTITY_KIND_KEYS[kind].one)
    : kind;
}

function warningText(warning: ImportWarning): string {
  const key =
    WARNING_REASONS[String(warning.reason ?? "")] ??
    "sdl.downloads.conflict.warning.generic";
  return t(key, {
    kind: kindWord(String(warning.kind ?? "")),
    name: String(warning.name ?? ""),
    other: String(warning.other ?? ""),
  });
}

function forget(kind: EntityKind, endpoint: string, stashId: string): void {
  if (kind === "performer") {
    forgetPerformerLink(endpoint, stashId);
    // The entity page resolves a link through this page-session memo too,
    // and the import makes its earlier "not linked" answer wrong.
    invalidateLocalMemos();
  } else if (kind === "studio") forgetStudioLink(endpoint, stashId);
  else forgetTagLink(endpoint, stashId);
}

export function ImportEntityButton(props: {
  kind: EntityKind;
  endpoint: string;
  stashId: string;
  /** The source's name, for the importer's name/alias match. */
  name?: string;
  /** The page re-reads the entity, which now has a local record. */
  onImported(localId: string): void;
}): unknown {
  const [busy, setBusy] = React.useState(false);

  const run = (): void => {
    if (busy) return;
    setBusy(true);
    void (async () => {
      try {
        const result = await importEntity(
          props.kind,
          props.endpoint,
          props.stashId,
          props.name
        );
        if (result.id) {
          forget(props.kind, props.endpoint, props.stashId);
          props.onImported(result.id);
          // A link added to an existing record is what this press was for:
          // the page now has a local record, like a freshly created one.
          pageActions().toast(
            t(
              result.created || result.linked
                ? "sdl.entities.import.done"
                : "sdl.entities.import.exists"
            )
          );
          return;
        }
        const warning = result.warnings[0];
        pageActions().toast(
          warning
            ? warningText(warning)
            : t("sdl.downloads.conflict.warning.generic", {
                kind: kindWord(props.kind),
                name: "",
                other: "",
              }),
          { variant: "warning" }
        );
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
      {t("sdl.entities.import.button")}
    </Button>
  );
}
