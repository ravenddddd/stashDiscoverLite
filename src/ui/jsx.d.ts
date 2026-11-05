/**
 * Minimal JSX typing.
 *
 * The plugin does not depend on `@types/react`: components run on Stash's React
 * instance, and the prop shapes are small enough that a permissive element map
 * is more useful than dragging React's full typings into a plugin build.
 */
declare namespace JSX {
  type Element = unknown;

  interface ElementChildrenAttribute {
    children: Record<string, never>;
  }

  interface IntrinsicAttributes {
    key?: string | number;
  }

  interface IntrinsicElements {
    [elementName: string]: Record<string, unknown>;
  }
}
