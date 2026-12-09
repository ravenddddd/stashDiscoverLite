/**
 * The Discover page's address, as one module.
 *
 * Reading, writing and building live apart (`read`, `apply`, `build`) and
 * share the tables in `views`; this module re-exports what the page, its
 * actions and the address tests read, and nothing else.
 */
export { applyAddress } from "./apply";
export { pathForView, viewHref } from "./build";
export { parseAddress } from "./read";
export {
  endpointFromSearch,
  ENTITY_ROUTES,
  ENTITY_VIEWS,
  entityPathWithoutId,
  type EntityKind,
  isDiscoverPath,
  PAGED_VIEWS,
  performerIdFromPath,
  performerTabFromPath,
  routableView,
  SORT_VIEWS,
  studioIdFromPath,
  studioTabFromPath,
  tagIdFromPath,
  tagTabFromPath,
  VIEWS,
  viewFromPath,
} from "./views";
