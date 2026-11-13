// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The action row under an entity page's details, in Stash's own shape.
 *
 * Stash draws the buttons of a detail page as a `details-edit` row under the
 * fields — 编辑, delete and the rest — and that is where a reader looks for
 * "the things I can do with this page". The plugin's page borrows the row for
 * the one action it has: opening the entity's real page in Stash. The icon
 * buttons beside the title stay what they are (the state pair, the same shape
 * as Stash's own heart and link icons there).
 *
 * Drawn only for an entity in the library: a source-only one has no page to
 * open, which is the same reason the state buttons are absent there.
 */
import { t } from "@/lib/i18n";
import { RouterLink } from "@/native/stash";
import { Tip } from "@/ui/tip";
import { React } from "@/ui/react";
import type { EntityKind } from "./entity-state-api";

/** `performer` -> `/performers/<id>`; the plural is the path's own spelling. */
function nativePath(kind: EntityKind, id: string): string {
  return `/${kind}s/${id}`;
}

export function EntityActions(props: {
  kind: EntityKind;
  id: string;
}): unknown {
  return (
    <Tip label={t("entity.openNative")}>
      <RouterLink
        to={nativePath(props.kind, props.id)}
        className="btn btn-primary"
      >
        {t("entity.openNative")}
      </RouterLink>
    </Tip>
  );
}
