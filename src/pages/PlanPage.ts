import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const PlanPage = Html.component({
  name: "PlanPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Meal Plan")],
  view: (h) => h.section.class("page-wide py-6").children("PlanPage"),
})
