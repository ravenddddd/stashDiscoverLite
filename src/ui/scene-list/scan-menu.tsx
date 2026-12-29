/**
 * The entity list's scan menu: new releases now, or the whole filmography.
 *
 * The standalone entity pages and the injected tab ask the same two questions
 * of the same source, so the control itself has one definition.
 */
import { t } from "@/lib/i18n";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faRotate,
  Icon,
} from "@/native/stash";
import { Tip } from "@/ui/tip";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function ScanMenu(props: { onLatest(): void; onFull(): void }): unknown {
  const title = t("sdl.discoverTab.scan.title");
  return (
    <Dropdown className="sdl-tab-scan">
      <Tip label={title}>
        <DropdownToggle
          variant="secondary"
          id="sdl-scan-toggle"
          aria-label={title}
        >
          <Icon icon={faRotate} />
        </DropdownToggle>
      </Tip>
      <DropdownMenu>
        <DropdownItem onClick={props.onLatest}>
          {t("sdl.discoverTab.scan.latest")}
        </DropdownItem>
        <DropdownItem onClick={props.onFull}>
          {t("sdl.discoverTab.scan.full")}
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
}
