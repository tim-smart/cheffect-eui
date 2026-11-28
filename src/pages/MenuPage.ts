import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const MenuPage = Html.component({
  name: "MenuPage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Menu")],
  view: (h) => h.section.class("page-wide py-6").children("MenuPage"),
})
