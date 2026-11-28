import type { Html } from "@effect/ui/html"
import type { IconNode } from "lucide"

/**
 * A lucide icon, drawn with the current text color. Decorative: the control
 * around it says what it does. Size it with classes, as `size-4`.
 */
export const Icon = <M>(
  h: Html.H<M>,
  icon: IconNode,
  options?: {
    readonly class?: string | undefined
    readonly strokeWidth?: number | undefined
  },
) =>
  h
    .el("svg")
    .attrs({
      xmlns: "http://www.w3.org/2000/svg",
      width: "24",
      height: "24",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": String(options?.strokeWidth ?? 2),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      class: options?.class
        ? `lucide shrink-0 ${options.class}`
        : "lucide shrink-0",
    })
    .children(
      icon.map(([tag, attrs]) =>
        h
          .el(tag)
          .attrs(
            Object.fromEntries(
              Object.entries(attrs).flatMap(([name, value]) =>
                value === undefined ? [] : [[name, String(value)]],
              ),
            ),
          ),
      ),
    )
