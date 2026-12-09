/**
 * Copied from Stash, ui/v2.5/src/components/Shared/StashID.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations:
 *  - the endpoint's display name arrives as a prop: the plugin already has the
 *    source's brand, so there is no configuration lookup here;
 *  - the link is built from the plugin's own box URL helper (the same origin
 *    rule the other source links use);
 *  - Stash's ExternalLink is a plain anchor with the same attributes, and an
 *    empty id renders just the name segment;
 *  - `StashIDsField` is not copied, and the component is renamed from
 *    `StashIDPill` to `StashIdPill` (the file is also where the shared
 *    `StashID` type lives).
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { boxWebBase } from "@/lib/box-url";
import { React } from "../../stash";

export type StashIdLinkType = "performers" | "scenes" | "studios" | "tags";

/** A stash-box link: the source, its id there, and the source's name. */
export interface StashID {
  endpoint: string;
  stash_id: string;
  /** The configured source's name, when the caller knows it. */
  name?: string;
}

export function StashIdPill(props: {
  /** The source's GraphQL endpoint; its origin is the web base. */
  endpoint: string;
  /** The source's display name, e.g. "StashDB". */
  endpointName: string;
  /** The entity's id on that source. */
  stashId: string;
  /** The source's page kind; scenes by default. */
  linkType?: StashIdLinkType;
}): unknown {
  const stashId = String(props.stashId ?? "").trim();
  const link =
    `${boxWebBase(props.endpoint)}/${props.linkType ?? "scenes"}/` + stashId;
  return (
    <span className="stash-id-pill" data-endpoint={props.endpointName}>
      <span>{props.endpointName}</span>
      {stashId ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          title={stashId}
        >
          {stashId}
        </a>
      ) : null}
    </span>
  );
}
