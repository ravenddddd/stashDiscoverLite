/**
 * A refresh behind rows already on screen.
 *
 * The entity hook and the injected tab both keep their rows while asking the
 * list for a fresh answer, and both report the same start, failure and finish
 * phases to their own host state.
 */
import type { PagedList, PagedPage } from "./paged-list";

interface QuietRefreshHooks {
  /** A refresh started; rows stay on screen. */
  onStart(): void;
  /** The refresh failed; the surface decides whether rows stay. */
  onFailure(failure: unknown): void;
  /** The refresh settled, successfully or not. */
  onFinish(): void;
}

export function quietRefresh<Page extends PagedPage>(
  list: PagedList<Page>,
  hooks: QuietRefreshHooks,
  force = true
): Promise<boolean> {
  hooks.onStart();
  return list
    .refresh({
      quiet: true,
      force,
      error: hooks.onFailure,
    })
    .finally(hooks.onFinish);
}
