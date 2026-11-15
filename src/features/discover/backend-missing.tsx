// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The page a reader gets when the Python half did not start.
 *
 * It replaces the plugin's whole page — no tabs, no buttons — because every
 * list and every decision read goes through that process: an empty list would
 * look like "nothing found" rather than "nothing can be read". The Stash
 * Python Path is shown because the interpreter is resolved from it first
 * (Stash's settings, not the plugin's).
 */
import { callGQL } from "@/api/stash";
import { SETUP_DOC_URL } from "@/constants";
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import { StatePanel } from "@/ui/scene-list/state";

export function BackendMissing(): unknown {
  const [pythonPath, setPythonPath] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    void callGQL<{
      configuration?: { general?: { pythonPath?: string | null } };
    }>("query { configuration { general { pythonPath } } }")
      .then((data) => {
        if (alive) {
          setPythonPath(data?.configuration?.general?.pythonPath ?? "");
        }
      })
      .catch(() => {
        if (alive) setPythonPath("");
      });
    return () => {
      alive = false;
    };
  }, []);

  const pathText =
    pythonPath === null
      ? ""
      : pythonPath
        ? t("backend.missing.path", { path: pythonPath })
        : t("backend.missing.pathUnset");

  return (
    <div className="sdl-backend-missing">
      <StatePanel kind="error" message={t("backend.missing.title")}>
        <div>{t("backend.missing.body")}</div>
        {pathText ? (
          <div className="sdl-backend-missing-path">{pathText}</div>
        ) : null}
        <div className="sdl-backend-missing-links">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.location.reload()}
          >
            {t("dp.state.retry")}
          </Button>
          <a
            className="btn btn-secondary btn-sm"
            href="/settings?tab=system"
            target="_blank"
            rel="noreferrer"
          >
            {t("backend.missing.settings")}
          </a>
          {SETUP_DOC_URL ? (
            <a
              className="btn btn-secondary btn-sm"
              href={SETUP_DOC_URL}
              target="_blank"
              rel="noreferrer"
            >
              {t("backend.missing.readme")}
            </a>
          ) : null}
        </div>
      </StatePanel>
    </div>
  );
}
