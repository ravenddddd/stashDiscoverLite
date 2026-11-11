/** Types for tools/repo.mjs, which the tests import directly. */

export function repoFromUrl(url: string | null | undefined): string | null;
export function repoFor(
  root: string,
  manifestUrl: string | null | undefined
): string | null;
export function schemaDocUrlFrom(repo: string | null | undefined): string;
export function schemaDocUrl(
  root: string,
  manifestUrl: string | null | undefined
): string;
