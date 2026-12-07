// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The small pieces Stash's detail pages share.
 *
 * Copied from Stash's detail page shell and used by the plugin's performer and
 * studio pages:
 *   ui/v2.5/src/components/Shared/DetailItem.tsx
 *   ui/v2.5/src/components/Shared/DetailsPage/{DetailTitle,AliasList,HeaderImage}.tsx
 *   ui/v2.5/src/components/Shared/CollapseButton.tsx
 *
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 */
import { t } from "@/lib/i18n";
import {
  Button,
  faChevronDown,
  faChevronUp,
  faCloud,
  FormattedMessage,
  Icon,
  React,
  Spinner,
} from "./stash";

/** A stash-box link: the source, its id there, and the source's name. */
export interface StashID {
  endpoint: string;
  stash_id: string;
  /** The configured source's name, when the caller knows it. */
  name?: string;
}

/** `DetailItem`: one labelled field in a detail group. */
export function DetailItem(props: {
  id?: string | null;
  value?: unknown;
  title?: string;
  fullWidth?: boolean;
}): unknown {
  if (!props.id || (!props.value && props.value !== 0)) return null;
  const id = props.id;
  const sanitised = id.replace(/_/g, "-");
  return (
    <div className={`detail-item ${id}`}>
      <span className={`detail-item-title ${sanitised}`}>
        <FormattedMessage id={id} />
        {props.fullWidth ? ":" : ""}
      </span>
      <span className={`detail-item-value ${sanitised}`} title={props.title}>
        {props.value}
      </span>
    </div>
  );
}

/** `ExpandCollapseButton` from `components/Shared/CollapseButton.tsx`. */
export function ExpandCollapseButton(props: {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}): unknown {
  return (
    <span className="detail-expand-collapse">
      <Button
        className="minimal expand-collapse"
        aria-label={t(
          props.collapsed ? "dp.detail.expand" : "dp.detail.collapse"
        )}
        onClick={(e: { stopPropagation(): void }) => {
          props.setCollapsed(!props.collapsed);
          e.stopPropagation();
        }}
      >
        <Icon icon={props.collapsed ? faChevronDown : faChevronUp} fixedWidth />
      </Button>
    </span>
  );
}

/** `DetailTitle` from `components/Shared/DetailsPage/DetailTitle.tsx`. */
export function DetailTitle(props: {
  name: string;
  classNamePrefix: string;
  /** Drawn before the name: the source-only marker. */
  pretitle?: unknown;
  children?: unknown;
}): unknown {
  return (
    <h2>
      {props.pretitle}
      <span className={`${props.classNamePrefix}-name`}>{props.name}</span>
      {props.children}
    </h2>
  );
}

/**
 * The cloud the plugin puts before a name that only exists on the source.
 *
 * Same marker as the card titles: dimmed, with the "not in library" tooltip.
 */
export function SourceCloud(): unknown {
  return (
    <span
      className="sdl-title-cloud"
      title={t("sdl.general.notInLibrary")}
      aria-label={t("sdl.general.notInLibrary")}
    >
      <Icon icon={faCloud} />
    </span>
  );
}

/** `AliasList` from `components/Shared/DetailsPage/AliasList.tsx`. */
export function AliasList(props: { aliases?: string[] }): unknown {
  if (!props.aliases?.length) return null;
  return (
    <div>
      <span className="alias-head">{props.aliases.join(", ")}</span>
    </div>
  );
}

/**
 * `DetailImage` from `components/Shared/DetailImage.tsx`.
 *
 * An SVG without an intrinsic size (a logo that only declares a `viewBox`)
 * lays out at 0x0 in an `<img>`. Stash gives it a width from a detached clone
 * of the node, so the browser's own size for the loaded SVG is used and the
 * aspect ratio still decides the height.
 */
export function DetailImage(props: {
  className?: string;
  src?: string;
  alt?: string;
}): unknown {
  const ref = React.useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  const fixWidth = React.useCallback(() => {
    const img = ref.current;
    if (!img) return;
    const rootSize =
      parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const fallback = Math.round(rootSize * 30);
    if (img.naturalWidth === 0) {
      img.setAttribute("width", String(fallback));
      return;
    }
    const clone = img.cloneNode() as HTMLImageElement;
    img.setAttribute("width", String(clone.naturalWidth || fallback));
  }, []);

  React.useLayoutEffect(() => {
    fixWidth();
  }, [props.src, fixWidth]);

  // A new source is a new download: the placeholder comes back until it
  // lands. The header floats the portrait beside the text, so an image with
  // no height yet leaves the text at the left edge and moves it — and
  // everything below — when the picture arrives. The placeholder holds that
  // box open in the meantime.
  React.useEffect(() => {
    setLoaded(false);
    // A cached picture (the same portrait the list already drew, or a local
    // asset) can finish before this handler is attached. The `load` event
    // will not fire again, so the placeholder would spin forever over an
    // image that is on screen. `complete` also covers a failed load, which is
    // settled for the same reason the error handler is.
    if (ref.current?.complete) setLoaded(true);
  }, [props.src]);

  const className =
    `sdl-detail-image${loaded ? "" : " is-pending"}` +
    (props.className ? ` ${props.className}` : "");

  return (
    <>
      <img
        ref={ref}
        className={className}
        src={props.src}
        alt={props.alt}
        onLoad={() => {
          setLoaded(true);
          fixWidth();
        }}
        // A broken image is a settled image: stop spinning, keep the box as
        // it renders rather than promising a picture that will not come.
        onError={() => setLoaded(true)}
      />
      {loaded ? null : (
        <span className="sdl-detail-image-spinner" role="status">
          <Spinner animation="border" />
          <span className="sr-only">{t("dp.state.loading")}</span>
        </span>
      )}
    </>
  );
}

/** `HeaderImage` from `components/Shared/DetailsPage/HeaderImage.tsx`. */
export function HeaderImage(props: { children?: unknown }): unknown {
  return <div className="detail-header-image">{props.children}</div>;
}
