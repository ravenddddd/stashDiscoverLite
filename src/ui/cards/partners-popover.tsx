/**
 * The "who did they appear with" button on a co-star card.
 *
 * The same control the scene card draws for its performers: Stash's
 * `HoverPopover` (portaled to the body, with its enter/leave delays) around a
 * `minimal` button, and one `PerformerTagRow` per partner — the portrait as a
 * link to that performer's page and the name as Stash's tag chip, written once
 * in `ui/cards/performer-tag-row` so the two cards cannot look different.
 */
import { HoverPopover } from "@/native/components/Shared/HoverPopover";
import { Button, faUser, Icon } from "@/native/stash";
import { PerformerTagRow } from "@/ui/cards/performer-tag-row";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export interface Partner {
  name?: string;
  image?: string;
  /** The partner's page in this plugin, when there is one. */
  href?: string;
}

export function PartnersPopoverButton(props: { partners: Partner[] }): unknown {
  if (!props.partners.length) return null;

  return (
    <HoverPopover
      className="performer-count"
      placement="bottom"
      content={
        <div>
          {props.partners.slice(0, 8).map((partner, index) => (
            <PerformerTagRow
              key={`${partner.name}:${index}`}
              performer={{
                key: `${partner.name}:${index}`,
                name: partner.name ?? "",
                image: partner.image,
                href: partner.href,
                // The partners are the subscribed performers whose scenes
                // these are: in the library, and followed, so the row wears
                // the same mark the cards do.
                local: true,
                state: "subscribed",
              }}
            />
          ))}
        </div>
      }
    >
      <Button className="minimal">
        <Icon icon={faUser} />
        <span>{props.partners.length}</span>
      </Button>
    </HoverPopover>
  );
}
