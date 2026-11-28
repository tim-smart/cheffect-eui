import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const GroceriesPage = Html.component({
  name: "GroceriesPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Groceries")],
  view: (h) => h.section.class("page-wide py-6").children("GroceriesPage"),
})
