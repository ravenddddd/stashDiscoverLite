/**
 * The local-scene picker for the "in the library" dialog.
 *
 * The action row's button is the toggle; the menu is a plain Bootstrap
 * dropdown whose items are drawn with Stash's own `scene-select-*` classes
 * (screenshot, title, studio, date, code), so it reads like the gallery
 * editor's scene picker without react-select's input box.
 */
import { t } from "@/lib/i18n";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faArrowUpRightFromSquare,
  Icon,
} from "@/native/stash";
import { TruncatedText } from "@/native/TruncatedText";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import type { LocalScene } from "./owned-scenes";

function sizeText(bytes: number): string {
  if (!bytes || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function titleOf(scene: LocalScene): string {
  return scene.title || scene.code || `#${scene.id}`;
}

function metaOf(scene: LocalScene): string {
  return [
    scene.code,
    scene.height > 0 ? `${scene.height}p` : "",
    sizeText(scene.size),
  ]
    .filter(Boolean)
    .join(" · ");
}

function SceneOption({ scene }: { scene: LocalScene }): unknown {
  const meta = metaOf(scene);
  return (
    <span className="scene-select-option">
      <span className="scene-select-row">
        {scene.screenshot ? (
          <img
            className="scene-select-image"
            src={scene.screenshot}
            loading="lazy"
            alt=""
          />
        ) : null}
        <span className="scene-select-details">
          <TruncatedText
            className="scene-select-title"
            text={titleOf(scene)}
            lineCount={1}
          />
          {scene.studio ? (
            <span className="scene-select-studio">{scene.studio}</span>
          ) : null}
          {scene.date ? (
            <span className="scene-select-date">{scene.date}</span>
          ) : null}
          {meta ? <span className="scene-select-code">{meta}</span> : null}
        </span>
      </span>
    </span>
  );
}

export function LocalSceneSelect(props: {
  scenes: LocalScene[];
  onOpen(id: string): void;
}): unknown {
  const label = t("modal.openInStash");
  return (
    <Dropdown className="sdl-open-stash" drop="up">
      <DropdownToggle
        variant="primary"
        id="sdl-open-stash-toggle"
        title={label}
        aria-label={label}
      >
        <span className="sdl-action-icon">
          <Icon icon={faArrowUpRightFromSquare} />
        </span>
        <span className="sdl-dp-btxt" data-sdl-lbl="">
          {label}
        </span>
      </DropdownToggle>
      <DropdownMenu>
        {props.scenes.map((scene) => (
          <DropdownItem key={scene.id} onClick={() => props.onOpen(scene.id)}>
            <SceneOption scene={scene} />
          </DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}
