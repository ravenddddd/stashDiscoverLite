/**
 * The Discover page's address, as one module.
 *
 * Reading, writing and building live apart (`read`, `apply`, `build`), and
 * share the tables in `views`; the page keeps one follower that applies what
 * `read` returns through `apply`, which is how the router's effect and the
 * polling fallback stopped being two implementations.
 */
export { applyAddress } from "./apply";
export type { AddressChanges } from "./apply";
export { buildAddress, pathForView, viewHref, viewPath } from "./build";
export type { AddressState } from "./build";
export { parseAddress } from "./read";
export type { Address, EntityAddress, PerformerListAddress } from "./read";
export {
  endpointFromSearch,
  ENTITY_KINDS,
  ENTITY_ROUTES,
  ENTITY_VIEWS,
  entityIdFromPath,
  entityPathWithoutId,
  entityTabFromPath,
  type EntityKind,
  type EntityRoute,
  isDiscoverPath,
  modeFromSearch,
  modeParam,
  type NavView,
  PAGED_VIEWS,
  PAGE_VIEWS,
  PERF_TABS,
  performerTabFromPath,
  performerIdFromPath,
  routableView,
  SOURCE_VIEWS,
  SORT_VIEWS,
  STUDIO_TABS,
  studioIdFromPath,
  studioTabFromPath,
  TAG_TABS,
  tagIdFromPath,
  tagTabFromPath,
  VIEWS,
  viewFromPath,
} from "./views";
