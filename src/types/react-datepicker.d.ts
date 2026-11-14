/**
 * `react-datepicker` without `@types/react`.
 *
 * The published types depend on `@types/react`, which would bring the real
 * JSX namespace into a project whose components deliberately return `unknown`
 * (the React instance is the host's, reached lazily). Installing them makes
 * every TSX file fail to type-check, so the module is declared here with the
 * one shape the plugin uses: a component taking props and rendering.
 *
 * The props are untyped on purpose: the picker's own surface is large, and the
 * filter's date field uses a handful of them. The values that cross it — the
 * selected `Date`, the `onChange` argument — are typed at the call site.
 */
declare module "react-datepicker" {
  const DatePicker: (props: Record<string, unknown>) => unknown;
  export default DatePicker;
}
