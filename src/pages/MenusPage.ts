import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const MenusPage = Html.component({
  name: "MenusPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Menus")],
  view: (h) => h.section.class("page-wide py-6").children("MenusPage"),
})
