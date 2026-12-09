// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * "Open in Stash" from the action row.
 *
 * One local record opens directly; several — the same box id can be linked to
 * duplicates — open a plain Bootstrap dropdown whose items are drawn with
 * Stash's own `scene-select-*` classes (screenshot, title, studio, date, code),
 * so it reads like the gallery editor's scene picker without react-select's
 * input box.
 */
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faArrowUpRightFromSquare,
  Icon,
} from "@/native/stash";
import { TruncatedText } from "@/native/components/Shared/TruncatedText";
import { React } from "@/ui/react";
import type { LocalScene } from "./local-scenes";

function openLocalScene(id: string): void {
  if (!id) return;
  window.open(
    appUrl(`/scenes/${encodeURIComponent(id)}`),
    "_blank",
    "noopener,noreferrer"
  );
}

export function OpenLocalScene(props: { scenes: LocalScene[] }): unknown {
  if (!props.scenes.length) return null;
  const label = t("sdl.dialog.action.openInStash");
  if (props.scenes.length === 1) {
    return (
      <Button
        variant="primary"
        className="sdl-open-stash-btn"
        aria-label={label}
        onClick={() => openLocalScene(props.scenes[0]?.id ?? "")}
      >
        <span className="sdl-action-icon">
          <Icon icon={faArrowUpRightFromSquare} />
        </span>
        <span className="sdl-dp-btxt" data-sdl-lbl="">
          {label}
        </span>
      </Button>
    );
  }
  return <LocalSceneSelect scenes={props.scenes} onOpen={openLocalScene} />;
}

function titleOf(scene: LocalScene): string {
  return scene.title || scene.code || `#${scene.id}`;
}

function metaOf(scene: LocalScene): string {
  return [scene.code, scene.height > 0 ? `${scene.height}p` : ""]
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

function LocalSceneSelect(props: {
  scenes: LocalScene[];
  onOpen(id: string): void;
}): unknown {
  const label = t("sdl.dialog.action.openInStash");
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
