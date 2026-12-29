/**
 * The phone / phone-slash path probe toggle and its help dialog.
 *
 * Shared by Whisparr's root rows and the downloader policy mapping so the
 * icon, variant, tooltip and context-menu explanation stay in one place.
 * The skipped side is the emphasised primary fill.
 */
import { t } from "@/lib/i18n";
import { faPhone, faPhoneSlash } from "@/native/stash";
import { InfoDialog } from "@/ui/controls/info-dialog";
import { IconToggle } from "@/ui/filters/icon-toggle";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function ProbeToggle(props: {
  probe: boolean;
  onChange(next: boolean): void;
  onHelp(): void;
}): unknown {
  return (
    <IconToggle
      icon={props.probe ? faPhone : faPhoneSlash}
      label={t(
        props.probe
          ? "sdl.settings.providers.probe.on"
          : "sdl.settings.providers.probe.off"
      )}
      variant={props.probe ? "secondary" : "primary"}
      size="sm"
      pressed={props.probe}
      onContextMenu={props.onHelp}
      onClick={() => props.onChange(!props.probe)}
    />
  );
}

export function ProbeHelpDialog(props: {
  show: boolean;
  name: string;
  onClose(): void;
}): unknown {
  if (!props.show) return null;
  return (
    <InfoDialog
      title={t("sdl.settings.providers.probe.help.title")}
      paragraphs={[
        t("sdl.settings.providers.probe.help.body", { name: props.name }),
      ]}
      onClose={props.onClose}
    />
  );
}
