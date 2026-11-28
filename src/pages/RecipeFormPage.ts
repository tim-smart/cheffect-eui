import { Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// TODO: port from the reference app
export const RecipeFormPage = Html.component({
  name: "RecipeFormPage",
  props: Schema.Struct({ id: Schema.UndefinedOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Add recipe")],
  view: (h) => h.section.class("page-wide py-6").children("RecipeFormPage"),
})
