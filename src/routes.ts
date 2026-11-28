import { Route } from "@effect/ui"
import { Schema } from "effect"

// The app's pages. Pages build links with `AppRoute.print`, and `App.ts`
// matches on the route to pick the page.
export const AppRoute = Route.union({
  Recipes: Route.make("/", { search: { q: Schema.optional(Schema.String) } }),
  Recipe: Route.make("/recipes/:id", { params: { id: Schema.String } }),
  AddRecipe: Route.make("/add"),
  EditRecipe: Route.make("/edit/:id", { params: { id: Schema.String } }),
  Import: Route.make("/import", {
    search: {
      title: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      url: Schema.optional(Schema.String),
    },
  }),
  Groceries: Route.make("/groceries"),
  Plan: Route.make("/plan"),
  Menus: Route.make("/menus"),
  Menu: Route.make("/menus/:id", { params: { id: Schema.String } }),
  Settings: Route.make("/settings"),
  NotFound: Route.make("/*"),
})

export type AppRoute = typeof AppRoute.Type

export const recipeHref = (id: string) =>
  AppRoute.print(AppRoute.Recipe({ params: { id } }))

export const editRecipeHref = (id: string) =>
  AppRoute.print(AppRoute.EditRecipe({ params: { id } }))

export const menuHref = (id: string) =>
  AppRoute.print(AppRoute.Menu({ params: { id } }))
