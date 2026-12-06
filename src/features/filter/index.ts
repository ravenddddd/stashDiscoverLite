/**
 * The filter stack, as one feature.
 *
 * The list chrome (`kit`), the scenes surface, its sidebar, the criteria
 * helpers and the address codec all edit one `ListFilterModel`; a surface
 * imports the hook it draws and nothing else.
 */
export { type SceneFilterKit, useSceneFilter } from "./scenes/filter";
export { usePerformerFilter } from "./performers/filter";
