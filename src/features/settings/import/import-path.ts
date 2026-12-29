/**
 * The sentence an import-path probe leaves.
 *
 * The downloader reports the folder in *its* namespace and Stash scans in
 * *its* own; containers usually mount the same NAS folder under different
 * names. The policies dialog runs the test and shows this sentence when the
 * pair cannot be used; a clean pass needs none, because the dialog's tag
 * already says it succeeded.
 */
import type { PathProbeResult } from "@/api/path-probe";
import { downloaderName } from "@/config/downloaders";
import { t } from "@/lib/i18n";

/** The provider's display name, or the generic word when it names none. */
function downloaderLabel(result: PathProbeResult): string {
  return downloaderName(result.provider ?? "") || t("sdl.general.downloader");
}

/** Whether a probe answer is a clean pass; warnings count as failures. */
export function probePasses(result: PathProbeResult | null): boolean {
  return result?.ok === true && result.warning !== "not_in_library";
}

/** The sentence for a probe answer; a clean success needs none. */
export function resultText(
  result: PathProbeResult
): { text: string; ok: boolean } | null {
  if (result.ok && !probePasses(result)) {
    return {
      text: t(
        "sdl.settings.providers.downloader.policies.path.failure.notInLibrary",
        {
          path: result.stash_path ?? "",
          stashes: (result.stashes ?? []).join(" / ") || "—",
        }
      ),
      ok: false,
    };
  }
  // A clean pass is already visible: the tag says it succeeded and the pair
  // is on the row. Saying it again in a sentence only adds noise.
  if (result.ok) return null;
  const path = result.stash_path ?? "";
  switch (result.error) {
    case "missing":
    case "not_dir":
      // Both mean the same thing to the reader: this path cannot be used
      // from Stash's side. The picker gives a fresh pick a real listing, so
      // these only answer for a saved pair whose folder has since gone.
      return {
        text: t(
          "sdl.settings.providers.downloader.policies.path.failure.unusable",
          { path }
        ),
        ok: false,
      };
    case "no_write":
      return {
        text: t(
          "sdl.settings.providers.downloader.policies.path.failure.noWrite",
          { path }
        ),
        ok: false,
      };
    case "not_visible":
      return {
        text: t(
          "sdl.settings.providers.downloader.policies.path.failure.notVisible",
          {
            name: downloaderLabel(result),
            from: result.downloader_path ?? "",
            path,
          }
        ),
        ok: false,
      };
    case "no_downloader_path":
      return {
        text: t(
          "sdl.settings.providers.downloader.policies.path.failure.noDownloaderPath",
          {
            name: downloaderLabel(result),
          }
        ),
        ok: false,
      };
    case "not_configured":
    case "unreachable": {
      // The settings know no downloader, or the one they name does not
      // answer; either way this probe could not read it.
      return {
        text: t(
          "sdl.settings.providers.downloader.policies.path.failure.unreachable",
          {
            name: downloaderLabel(result),
          }
        ),
        ok: false,
      };
    }
    default:
      return {
        text: t("sdl.general.failed", {
          subject: t("sdl.settings.providers.downloader.policies.path.subject"),
          message: result.detail ?? "",
        }),
        ok: false,
      };
  }
}
