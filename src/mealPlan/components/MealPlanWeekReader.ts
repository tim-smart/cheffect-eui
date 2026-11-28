import { MealPlanWeek } from "#queries/mealPlan/MealPlanWeek"
import { Component } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"

// The meal plan's week waits for its entries and notes, and reading them for
// the first time takes a moment, so the first visit would show the page's
// header and then its days. The root renders this to read the week while the
// app starts; the plan page shares its query and opens with the week loaded.
export const MealPlanWeekReaderNoDeps = Html.component({
  name: "MealPlanWeekReader",
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    week: { query: MealPlanWeek, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.div.class("hidden"),
})

export const MealPlanWeekReader = MealPlanWeekReaderNoDeps.pipe(
  Component.provide(MealPlanWeek.layer),
)
