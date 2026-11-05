/**
 * The scene card and the grid around it.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec).
 * The cover and the tag/performer hover popovers are still DOM builders and are
 * hosted in slots, so the image fallback and the popover behaviour keep their
 * single implementation.
 */
import { t } from "../lib/i18n";
import {
  type CardEntry,
  getTabCards,
  getTabCardsHandlers,
  subscribeTabCards,
  type TabCardsState,
} from "../state/tab-cards";
import { React, getReactDOMClient, hasReact } from "./react";
import { HoverPopover } from "./hover-popover";
import { performerScenesUrl, performerUrl, tagScenesUrl } from "../native/nav";
import { Icon } from "./icons";

function nativeLibraries(): {
  Badge?: unknown;
  Link?: unknown;
} {
  if (typeof window === "undefined") return {};
  const api = (
    window as Window & {
      PluginApi?: {
        libraries?: {
          Bootstrap?: { Badge?: unknown };
          ReactRouterDOM?: { Link?: unknown };
        };
      };
    }
  ).PluginApi;
  return {
    Badge: api?.libraries?.Bootstrap?.Badge,
    Link: api?.libraries?.ReactRouterDOM?.Link,
  };
}

/** Stash's TagLink markup: a secondary Badge with .tag-item.tag-link. */
function TagLink({ tag }: { tag: { id: string; name: string } }): unknown {
  const { Badge } = nativeLibraries();
  const children = tag.id ? (
    <a href={tagScenesUrl(tag.id, tag.name)}>{tag.name}</a>
  ) : (
    <span>{tag.name}</span>
  );
  if (Badge) {
    return React.createElement(
      Badge,
      { className: "tag-item tag-link", variant: "secondary" },
      children
    );
  }
  return (
    <span className="badge bg-secondary tag-item tag-link">{children}</span>
  );
}

/** Stash's PerformerPopoverButton row: thumbnail link + name badge. */
function PerformerRow(props: {
  id: string;
  name: string;
  image: string;
}): unknown {
  const { Badge } = nativeLibraries();
  const badgeChildren = (
    <a href={performerScenesUrl(props.id, props.name)}>{props.name}</a>
  );
  const badge = Badge ? (
    React.createElement(
      Badge,
      { className: "tag-item tag-link d-block", variant: "secondary" },
      badgeChildren
    )
  ) : (
    <span className="badge bg-secondary tag-item tag-link d-block">
      {badgeChildren}
    </span>
  );

  return (
    <div className="performer-tag-container row" key={props.id}>
      <a
        href={performerUrl(props.id)}
        className="performer-tag col m-auto zoom-2"
      >
        <img className="image-thumbnail" alt={props.name} src={props.image} />
      </a>
      {badge}
    </div>
  );
}

function CardPopovers({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  if (!view.tags.length && !view.performers.length) return null;

  return (
    <>
      <hr />
      <div role="group" className="card-popovers btn-group">
        {view.tags.length ? (
          <HoverPopover
            className="tag-count"
            placement="bottom"
            content={
              <div>
                {view.tags.map((tag) => (
                  <TagLink key={tag.id || tag.name} tag={tag} />
                ))}
              </div>
            }
          >
            <button type="button" className="minimal btn btn-primary">
              <Icon name="faTag" />
              <span>{view.tags.length}</span>
            </button>
          </HoverPopover>
        ) : null}
        {view.performers.length ? (
          <HoverPopover
            className="performer-count"
            placement="bottom"
            content={
              <div>
                {view.performers.map((performer) => (
                  <PerformerRow
                    key={performer.id}
                    id={performer.id}
                    name={performer.name}
                    image={performer.image}
                  />
                ))}
              </div>
            }
          >
            <button type="button" className="minimal btn btn-primary">
              <Icon name="faUser" />
              <span>{view.performers.length}</span>
            </button>
          </HoverPopover>
        ) : null}
      </div>
    </>
  );
}

function SceneCard({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const coverRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (coverRef.current) {
      getTabCardsHandlers().renderCover?.(coverRef.current, entry.item);
    }
  }, [entry.key]);

  function onClick(): void {
    getTabCardsHandlers().onCard?.(entry.item, cardRef.current);
  }

  return (
    <div
      ref={(element: HTMLDivElement | null) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdrItem?: unknown }).__sdrItem =
            entry.item;
        }
      }}
      className={`scene-card zoom-${view.zoom} grid-card card sdr-scene-card`}
      onClick={onClick}
    >
      <div className="video-section thumbnail-section">
        {view.boxBadge ? (
          <span className="sdr-overlay-box">{view.boxBadge}</span>
        ) : null}
        {view.ignoredBadge ? (
          <span className="sdr-overlay-ignored">{t("card.ignored")}</span>
        ) : null}
        {view.previewBadge ? (
          <span className="sdr-overlay-preview">{t("card.preview")}</span>
        ) : null}
        <div className="scene-card-preview" ref={coverRef} />
        {view.studio ? (
          <div className="studio-overlay">
            <a
              onClick={(event: { preventDefault(): void }) =>
                event.preventDefault()
              }
            >
              {view.studio}
            </a>
          </div>
        ) : null}
        {view.duration ? (
          <div className="scene-specs-overlay">
            <span className="overlay-duration">{view.duration}</span>
          </div>
        ) : null}
      </div>

      <div className="card-section">
        <h5 className="card-section-title flex-aligned">
          <div className="TruncatedText">
            {view.title || t("card.untitled")}
          </div>
        </h5>
        <div className="scene-card__details">
          {view.date ? (
            <span className="scene-card__date">{view.date}</span>
          ) : null}
          {view.details ? (
            <div className="TruncatedText scene-card__description">
              {view.details}
            </div>
          ) : null}
        </div>
        <CardPopovers entry={entry} />
      </div>
    </div>
  );
}

export function SceneGrid(): unknown {
  const state: TabCardsState = React.useSyncExternalStore(
    subscribeTabCards,
    getTabCards,
    getTabCards
  );
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (state.visible) getTabCardsHandlers().afterLayout?.();
  }, [state.revision, state.visible]);

  if (!state.visible) return null;

  return (
    <div className="sdr-card-grid" data-zoom={String(state.zoom)} ref={gridRef}>
      {state.cards.map((entry) => (
        <SceneCard key={entry.key} entry={entry} />
      ))}
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabCards(container: Element): void {
  unmountTabCards();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(SceneGrid, null));
}

export function unmountTabCards(): void {
  if (!root) return;
  root.unmount();
  root = null;
}
