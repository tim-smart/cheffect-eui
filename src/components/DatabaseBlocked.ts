import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const DatabaseBlocked = Html.component({
  name: "DatabaseBlocked",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.div(),
})
