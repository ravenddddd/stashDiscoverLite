/**
 * Markup that is a module constant.
 *
 * The page's tab and refresh icons are SVG strings defined in `ui/dom.ts`;
 * none of them contains reader input. JSX cannot express a string of elements
 * without a parser, so the string goes into the DOM here — one explicit place,
 * with the strings read only from `icons`. The wrapper is `display: contents`
 * so the shell's flex layouts still see the SVG and the label directly.
 */
import { React } from "@/ui/react";

export function StaticMarkup(props: {
  html: string;
  className?: string;
}): unknown {
  return React.createElement("span", {
    className: props.className,
    style: { display: "contents" },
    dangerouslySetInnerHTML: { __html: props.html },
  });
}
