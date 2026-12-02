// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/PopoverCountButton.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the library's filter model is not available here, so the link
 * comes from `native/nav.ts` (plain `/scenes?c=…` / `/images?c=…`); the
 * count is never abbreviated; a source performer has no local list page, so
 * without a URL the button is not a link. A caller may supply `wrap` to put
 * its own tooltip around the body: the plugin's `Tip` lives under `ui/`,
 * which a copy may not import.
 */
import { React } from "./stash";
import { appUrl } from "@/lib/url";
import {
  Button,
  Icon,
  OverlayTrigger,
  Tooltip,
  faImage,
  faPlayCircle,
} from "./stash";

export type CountType = "scene" | "image";

export function PopoverCountButton(props: {
  className?: string;
  /** A Stash path (`/scenes?c=…`); the plugin's own paths are relative. */
  url?: string | null;
  type: CountType;
  count: number;
  /** The tooltip text, e.g. "12 scenes". */
  title: string;
  /** The caller's tooltip around the body, when it wants its own. */
  wrap?: (body: unknown, title: string) => unknown;
}): unknown {
  const icon = props.type === "scene" ? faPlayCircle : faImage;
  const button = (
    <Button className="minimal" aria-label={props.title}>
      <Icon icon={icon} />
      <span>{props.count}</span>
    </Button>
  );

  // No local page for a source-only performer: a plain span, not a link.
  const body = props.url ? (
    <a
      className={props.className}
      href={appUrl(props.url)}
      onClick={(event: Event) => event.stopPropagation()}
    >
      {button}
    </a>
  ) : (
    <span className={props.className}>{button}</span>
  );

  if (props.wrap) return props.wrap(body, props.title);

  return (
    <OverlayTrigger
      overlay={
        <Tooltip id={`${props.type}-count-tooltip`}>{props.title}</Tooltip>
      }
      placement="bottom"
    >
      {body}
    </OverlayTrigger>
  );
}
