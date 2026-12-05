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
import { t } from "@/lib/i18n";

/** The sentence for a probe answer; a clean success needs none. */
export function resultText(
  result: PathProbeResult
): { text: string; ok: boolean } | null {
  if (result.ok && result.warning === "not_in_library") {
    return {
      text: t("sdl.settings.integrations.path.notInLibrary", {
        path: result.stash_path ?? "",
        stashes: (result.stashes ?? []).join(" / ") || "—",
      }),
      ok: false,
    };
  }
  // A clean pass is already visible: the tag says it succeeded and the pair
  // is on the row. Saying it again in a sentence only adds noise.
  if (result.ok) return null;
  const path = result.stash_path ?? "";
  switch (result.error) {
    case "missing":
      return {
        text: t("sdl.settings.integrations.path.missing", { path }),
        ok: false,
      };
    case "not_dir":
      return {
        text: t("sdl.settings.integrations.path.notDir", { path }),
        ok: false,
      };
    case "no_write":
      return {
        text: t("sdl.settings.integrations.path.noWrite", { path }),
        ok: false,
      };
    case "not_visible":
      return {
        text: t("sdl.settings.integrations.path.notVisible", {
          from: result.downloader_path ?? "",
          path,
        }),
        ok: false,
      };
    case "unsupported":
      return {
        text: t("sdl.settings.integrations.path.unsupported", {
          provider: result.provider ?? "",
        }),
        ok: false,
      };
    case "needs_path":
      return { text: t("sdl.settings.integrations.path.needsPath"), ok: false };
    case "not_configured":
      return {
        text: t("sdl.settings.integrations.path.notConfigured"),
        ok: false,
      };
    case "no_downloader_path":
      return {
        text: t("sdl.settings.integrations.path.noDownloaderPath"),
        ok: false,
      };
    case "unreachable":
      return {
        text: t("sdl.settings.integrations.path.unreachable", {
          detail: result.detail ?? "",
        }),
        ok: false,
      };
    default:
      return {
        text: t("sdl.settings.integrations.path.failed", {
          detail: result.detail ?? "",
        }),
        ok: false,
      };
  }
}
