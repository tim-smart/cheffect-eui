import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { ChefHat } from "lucide"
import { Icon } from "@/components/Icon"
import { buttonClass } from "@/components/ui/button"

export const NotFoundPage = Html.component({
  name: "NotFoundPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Page not found")],
  view: (h) =>
    h.section
      .class("page-wide py-16 text-center")
      .children(
        Icon(h, ChefHat, {
          class: "w-16 h-16 text-muted-foreground/50 mx-auto mb-4",
        }),
        h.h2
          .class("font-display text-2xl font-medium mb-2")
          .children("Page not found"),
        h.p
          .class("text-muted-foreground mb-6")
          .children("There's nothing at this address."),
        h.a.attr("href", "/").class(buttonClass()).children("Back to recipes"),
      ),
})
