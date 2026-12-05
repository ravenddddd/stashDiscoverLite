/**
 * Whisparr v3's settings check.
 *
 * The check is also the card's options source: the same answer carries the
 * version, the quality profiles and root folders the selects offer, and the
 * plugin-side verdict on the path mapping. The values in the call are what
 * the reader currently sees, so a just-edited field is what gets checked.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface WhisparrProfile {
  id: number | string;
  name: string;
}

export interface WhisparrRootFolder {
  path: string;
  freeSpace?: number | null;
}

export interface WhisparrTag {
  id: number | string;
  label: string;
}

export interface WhisparrMapping {
  root: string;
  path: string;
  exists: boolean;
  in_library: boolean;
}

export interface WhisparrCheck {
  state: "ok" | "fail";
  /** A message object (`{code, params}`), as the backend builds it. */
  detail?: ServerText;
  hint?: ServerText;
  checked_at?: number;
  version?: string;
  quality_profiles?: WhisparrProfile[];
  root_folders?: WhisparrRootFolder[];
  tags?: WhisparrTag[];
  mappings?: WhisparrMapping[];
}

export function whisparrCheck(input: {
  url: string;
  apiKey: string;
  qualityProfileId: string;
  roots: Array<{ root: string; stashPath: string }>;
}): Promise<WhisparrCheck> {
  return runPluginOp<WhisparrCheck>({
    mode: "test_whisparr",
    url: input.url,
    api_key: input.apiKey,
    quality_profile_id: input.qualityProfileId,
    roots: JSON.stringify(input.roots),
  });
}

export interface WhisparrPushResult {
  /** The ledger status after the push (requested / done / the row's state). */
  state: string;
  movie_id?: string;
  tracked?: boolean;
}

/** Hand one StashDB scene to Whisparr: add or reuse the movie, then search. */
export function whisparrPush(input: {
  endpoint: string;
  sceneId: string;
  title: string;
  code: string;
}): Promise<WhisparrPushResult> {
  return runPluginOp<WhisparrPushResult>({
    mode: "push_whisparr",
    endpoint: input.endpoint,
    scene_id: input.sceneId,
    title: input.title,
    code: input.code,
  });
}

export type WhisparrAction = "cancel" | "retry" | "track" | "untrack";

/** Cancel or retry one Whisparr row (the downloads page's own controls). */
export function whisparrAct(
  sceneKey: string,
  action: WhisparrAction
): Promise<{ state: string }> {
  return runPluginOp<{ state: string }>({
    mode: "whisparr_action",
    scene_key: sceneKey,
    action,
  });
}
