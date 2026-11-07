/**
 * The "ignore this performer" button, shared by the performer modal and the
 * performer filter view.
 *
 * The look is the scene modal's ban button — native `btn-secondary`, turning
 * `btn-danger` while it asks for the second click — and this module owns what
 * happens after the confirmation: the record, the announcement, the undo.
 */
import { t } from "@/lib/i18n";
import { faBan, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { ignorePerformer, removePerformerIgnore, toast } from "../bridge";

export interface IgnoredPerformer {
  stashId: string;
  name?: string;
  image?: string;
  aliases?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

export function PerfIgnoreButton(props: {
  endpoint: string;
  performer: IgnoredPerformer;
  /** Runs on success (the modal closes). */
  after?: () => void;
}): unknown {
  const [armed, setArmed] = React.useState(false);

  React.useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => {
      clearTimeout(timer);
    };
  }, [armed]);

  const confirm = () => {
    setArmed(false);
    const performer = props.performer;
    const result = ignorePerformer({
      endpoint: props.endpoint,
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
    props.after?.();
  };

  return (
    <button
      type="button"
      className={`btn sdr-ban-btn ${armed ? "btn-danger" : "btn-secondary"}`}
      data-armed={armed ? "1" : undefined}
      title={t("dp.ignorePerf.title")}
      aria-label={t("dp.ignorePerf.aria")}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        confirm();
      }}
    >
      <span className="sdr-dp-banico">
        <Icon icon={faBan} />
      </span>
      <span>
        {armed ? t("modal.ignore.confirm") : t("dp.ignorePerf.label")}
      </span>
    </button>
  );
}
