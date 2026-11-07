/**
 * The "ignore this performer" button, shared by the performer modal and the
 * performer filter view.
 *
 * The look comes from the main bundle's ban button (the same one the scene
 * modal uses, with its two-click confirmation); this module only owns what
 * happens after the confirmation: the record, the announcement, the undo.
 */
import { t } from "@/lib/i18n";
import {
  banButton,
  ignorePerformer,
  removePerformerIgnore,
  toast,
} from "../bridge";

export interface IgnoredPerformer {
  stashId: string;
  name?: string;
  image?: string;
  aliases?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

/** Ignores one performer; `after` runs on success (the modal closes). */
export function perfIgnoreButton(
  endpoint: string,
  performer: IgnoredPerformer,
  after?: () => void
): HTMLElement | null {
  const button = banButton({
    label: t("dp.ignorePerf.label"),
    title: t("dp.ignorePerf.title"),
    aria: t("dp.ignorePerf.aria"),
    onConfirm: () => {
      const result = ignorePerformer({
        endpoint,
        stashId: performer.stashId,
        name: performer.name,
        image: performer.image,
        aliases: performer.aliases,
        country: performer.country,
        birthdate: performer.birthdate,
        gender: performer.gender,
      });
      if (!result.ok) {
        toast(t("dp.ignorePerf.failed"), { duration: 6000 });
        return;
      }
      try {
        window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
      } catch {
        /* the finder simply keeps the performer */
      }
      toast(t("dp.ignorePerf.done", { name: performer.name || "" }), {
        actionText: t("dp.ignorePerf.undo"),
        onAction: () => {
          if (result.key) removePerformerIgnore(result.key);
          try {
            window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
          } catch {
            /* nothing to restore if the event cannot be sent */
          }
        },
      });
      after?.();
    },
  });
  return button ?? null;
}
