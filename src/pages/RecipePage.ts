import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const RecipePage = Html.component({
  name: "RecipePage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Recipe")],
  view: (h) => h.section.class("page-wide py-6").children("RecipePage"),
})
