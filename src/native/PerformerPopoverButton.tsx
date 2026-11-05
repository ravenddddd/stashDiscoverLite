// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/PerformerPopoverButton.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; the router Link is a plain anchor;
 * sortPerformers is a local name sort; PerformerLink comes from ./TagLink.
 */
import { HoverPopover } from "./HoverPopover";
import { performerUrl } from "./nav";
import { Button, Icon, React, faUser } from "./stash";
import { PerformerLink } from "./TagLink";

export interface PopoverPerformer {
  id: string;
  name: string;
  image_path?: string | null;
  disambiguation?: string | null;
}

function sortPerformers(performers: PopoverPerformer[]): PopoverPerformer[] {
  return performers.slice().sort((a, b) => a.name.localeCompare(b.name));
}

export function PerformerPopoverButton(props: {
  performers: PopoverPerformer[];
}): unknown {
  const sorted = sortPerformers(props.performers ?? []);
  const popoverContent = sorted.map((performer) => (
    <div className="performer-tag-container row" key={performer.id}>
      <a
        href={performerUrl(performer.id)}
        className="performer-tag col m-auto zoom-2"
      >
        <img
          className="image-thumbnail"
          alt={performer.name}
          src={performer.image_path ?? ""}
        />
      </a>
      <PerformerLink performer={performer} className="d-block" />
    </div>
  ));

  return (
    <HoverPopover
      className="performer-count"
      placement="bottom"
      content={popoverContent}
    >
      <Button className="minimal">
        <Icon icon={faUser} />
        <span>{props.performers.length}</span>
      </Button>
    </HoverPopover>
  );
}
