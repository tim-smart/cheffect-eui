import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Settings")],
  view: (h) => h.section.class("page-wide py-6").children("SettingsPage"),
})
