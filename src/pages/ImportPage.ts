import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { AppRoute } from "@/routes"

const ImportRoute = AppRoute.subset(["Import"])

// TODO: port from the reference app
export const ImportPage = Html.component({
  name: "ImportPage",
  props: Schema.Struct({ route: ImportRoute }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Import recipe")],
  view: (h) => h.section.class("page-wide py-6").children("ImportPage"),
})
