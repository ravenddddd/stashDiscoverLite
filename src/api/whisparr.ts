/**
 * Whisparr v3's settings check.
 *
 * The check is also the card's options source: the same answer carries the
 * version, the quality profiles and root folders the selects offer, and the
 * plugin-side verdict on the path mapping. The values in the call are what
 * the reader currently sees, so a just-edited field is what gets checked.
 */
import type { ConnectionCheck } from "./connection";
import { runPluginOp } from "./plugin-op";

interface WhisparrProfile {
  id: number | string;
  name: string;
}

interface WhisparrRootFolder {
  path: string;
  freeSpace?: number | null;
}

interface WhisparrTag {
  id: number | string;
  label: string;
}

interface WhisparrMapping {
  root: string;
  path: string;
  exists: boolean;
  in_library: boolean;
}

export interface WhisparrCheck extends ConnectionCheck {
  quality_profiles?: WhisparrProfile[];
  root_folders?: WhisparrRootFolder[];
  tags?: WhisparrTag[];
  mappings?: WhisparrMapping[];
  /** False when the check was accepted without the marker probe. */
  tested?: boolean;
}

export function whisparrCheck(input: {
  url: string;
  apiKey: string;
  qualityProfileId: string;
  roots: Array<{ root: string; stashPath: string; probe?: boolean }>;
  connectionOnly?: boolean;
  downloadOnly?: boolean;
}): Promise<WhisparrCheck> {
  return runPluginOp<WhisparrCheck>({
    mode: "test_whisparr",
    url: input.url,
    api_key: input.apiKey,
    quality_profile_id: input.qualityProfileId,
    roots: JSON.stringify(input.roots),
    ...(input.connectionOnly ? { connection_only: true } : {}),
    ...(input.downloadOnly !== undefined
      ? { download_only: input.downloadOnly }
      : {}),
  });
}

interface WhisparrPushResult {
  /** The ledger status after the push (requested / done / the row's state). */
  state: string;
  movie_id?: string;
  tracked?: boolean;
}

/** What one push may override from the saved Whisparr settings. */
export interface WhisparrPushOverrides {
  root: string;
  stashPath: string;
  qualityProfileId: string;
  movieTags: string[];
  groupId: string;
  groupName: string;
  tagIds: string[];
}

/** Hand one StashDB scene to Whisparr: add or reuse the movie, then search. */
export function whisparrPush(input: {
  endpoint: string;
  sceneId: string;
  title: string;
  code: string;
  overrides?: WhisparrPushOverrides;
}): Promise<WhisparrPushResult> {
  const args: Record<string, unknown> = {
    mode: "push_whisparr",
    endpoint: input.endpoint,
    scene_id: input.sceneId,
    title: input.title,
    code: input.code,
  };
  const overrides = input.overrides;
  if (overrides) {
    args.root = overrides.root;
    args.stash_path = overrides.stashPath;
    args.quality_profile_id = overrides.qualityProfileId;
    args.movie_tags = JSON.stringify(overrides.movieTags);
    args.group_id = overrides.groupId;
    args.group_name = overrides.groupName;
    args.tag_ids = JSON.stringify(overrides.tagIds);
  }
  return runPluginOp<WhisparrPushResult>(args);
}

export type WhisparrAction = "cancel" | "retry" | "remove";

/** One Whisparr row's action (the downloads page's own controls). */
export interface WhisparrActionResult {
  state: string;
  /** A running queue entry could not be stopped; the movie still went. */
  queue_failed?: boolean;
}

export function whisparrAct(
  sceneKey: string,
  action: WhisparrAction,
  options?: { files?: boolean }
): Promise<WhisparrActionResult> {
  return runPluginOp<WhisparrActionResult>({
    mode: "whisparr_action",
    scene_key: sceneKey,
    action,
    ...(options?.files ? { files: true } : {}),
  });
}
