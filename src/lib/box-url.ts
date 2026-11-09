/**
 * A stash-box's web address, derived from its GraphQL endpoint.
 *
 * A box endpoint is `<origin>/graphql` (sometimes with a sub-path); the web UI
 * lives at the origin. Endpoints that do not parse are trimmed by hand rather
 * than thrown away.
 */

export function boxWebBase(endpoint: string): string {
  try {
    return new URL(endpoint).origin;
  } catch {
    return endpoint.replace(/\/graphql\/?$/, "").replace(/\/+$/, "");
  }
}

export function boxSceneUrl(endpoint: string, sceneId: string): string {
  return `${boxWebBase(endpoint)}/scenes/${sceneId}`;
}

export function boxStudioUrl(endpoint: string, studioId: string): string {
  return `${boxWebBase(endpoint)}/studios/${studioId}`;
}
