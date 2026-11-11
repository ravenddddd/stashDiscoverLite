// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * A two-step button: the first click arms it, the second runs the action.
 *
 * The armed look is the danger colour, the same language the dialog's ignore
 * button uses; it disarms itself after a few seconds so a stray first click
 * never leaves a live destructive button behind.
 */
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";

export function ArmedButton(props: {
  label: string;
  disabled?: boolean;
  onRun(): void;
}): unknown {
  const [armed, setArmed] = React.useState(false);
  React.useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <Button
      variant="danger"
      disabled={props.disabled}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        props.onRun();
      }}
    >
      {armed ? t("dp.db.confirm") : props.label}
    </Button>
  );
}
