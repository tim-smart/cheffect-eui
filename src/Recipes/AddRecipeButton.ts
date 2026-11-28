import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const AddRecipeButton = Html.component({
  name: "AddRecipeButton",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.div(),
})
