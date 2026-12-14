/**
 * Copied from Stash, ui/v2.5/src/components/Shared/PopoverCountButton.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the library's filter model is not available here, so the link
 * comes from `native/utils/navigation.ts` (plain `/scenes?c=…` / `/images?c=…`); the
 * count is never abbreviated; a source performer has no local list page, so
 * without a URL the button is not a link. The tooltip is Stash's pluralized
 * "N scenes" / "N images" unless the caller names one. A caller may supply
 * `wrap` to put its own tooltip around the body: the plugin's `Tip` lives
 * under `ui/`, which a copy may not import. `showZero`, the `Count` export
 * and the six link types the plugin never draws are not copied; the two it
 * does draw (scene, image) are.
 */
import { getLocale, t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "../../stash";
import { appUrl } from "@/lib/url";
import {
  Button,
  Icon,
  OverlayTrigger,
  Tooltip,
  faImage,
  faPlayCircle,
} from "../../stash";

type CountType = "scene" | "image";

/** The catalog key for each count, one and several. */
const COUNT_KEYS: Record<CountType, { one: string; other: string }> = {
  scene: { one: "native.scene", other: "native.scenes" },
  image: { one: "native.image", other: "native.images" },
};

/** `getTitle` from the upstream file: "N scenes", in the reader's language. */
function nativeTitle(type: CountType, count: number): string {
  const category = new Intl.PluralRules(getLocale() || undefined).select(count);
  const keys = COUNT_KEYS[type];
  return `${count} ${t(category === "one" ? keys.one : keys.other)}`;
}

export function PopoverCountButton(props: {
  className?: string;
  /** A Stash path (`/scenes?c=…`); the plugin's own paths are relative. */
  url?: string | null;
  type: CountType;
  count: number;
  /** The tooltip text; Stash's "N scenes" / "N images" when absent. */
  title?: string;
  /** The caller's tooltip around the body, when it wants its own. */
  wrap?: (body: unknown, title: string) => unknown;
}): unknown {
  const icon = props.type === "scene" ? faPlayCircle : faImage;
  const title = props.title ?? nativeTitle(props.type, props.count);
  const button = (
    <Button className="minimal" aria-label={title}>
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

  if (props.wrap) return props.wrap(body, title);

  return (
    <OverlayTrigger
      overlay={<Tooltip id={`${props.type}-count-tooltip`}>{title}</Tooltip>}
      placement="bottom"
    >
      {body}
    </OverlayTrigger>
  );
}
