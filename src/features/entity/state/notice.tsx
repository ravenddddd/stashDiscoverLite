// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The note an ignored entity's page shows in place of its works.
 *
 * Shared by the Discover entity pages and the tab Stash's own entity pages
 * carry, so the two say the same thing and offer the same way back. The
 * restore button is the state's own control in another shape: the two buttons
 * beside the title are the usual way, and this one exists because the list the
 * reader came for is the thing the state took away.
 */
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";

export function IgnoredNotice(props: { onRestore(): void }): unknown {
  return (
    <div className="sdl-source-hint">
      <h4>{t("sdl.entities.ignored.title")}</h4>
      <p className="text-muted">{t("sdl.entities.ignored.hint")}</p>
      <Button variant="primary" onClick={props.onRestore}>
        {t("sdl.entities.ignored.restore")}
      </Button>
    </div>
  );
}
