import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Html, HtmlHead } from "@effect/ui/html"
import { Layer, Schema } from "effect"
import type { IconNode } from "lucide"
import { BookOpen, Calendar, ChefHat, Settings, ShoppingCart } from "lucide"
import { AiChat } from "./aiChat/components/AiChat.ts"
import { AppLifetime } from "./AppLifetime.ts"
import { AppServices } from "./AppServices.ts"
import { DatabaseBlocked } from "./database/components/DatabaseBlocked.ts"
import { AddRecipePage } from "./pages/add/AddRecipePage.ts"
import { EditRecipePage } from "./pages/edit/EditRecipePage.ts"
import { GroceriesPage } from "./pages/groceries/GroceriesPage.ts"
import { ImportPage } from "./pages/import/ImportPage.ts"
import { MenuPage } from "./pages/menus/MenuPage.ts"
import { MenusPage } from "./pages/menus/MenusPage.ts"
import { NotFoundPage } from "./pages/NotFoundPage.ts"
import { PlanPage } from "./pages/plan/PlanPage.ts"
import { MealPlanWeekReader } from "./mealPlan/components/MealPlanWeekReader.ts"
import { RecipePage } from "./pages/recipes/RecipePage.ts"
import { RecipesPage } from "./pages/RecipesPage.ts"
import { SettingsPage } from "./pages/settings/SettingsPage.ts"
import { AddRecipeButton } from "./recipes/components/AddRecipeButton.ts"
import { QuickSearch } from "./recipes/components/QuickSearch.ts"
import { AppRoute } from "./routes.ts"
import { JoinLinkPrompt } from "./sync/components/JoinLinkPrompt.ts"
import { Toaster } from "./toasts/components/Toaster.ts"

type Tab = "Recipes" | "Groceries" | "Plan" | "Menus"

const tabs: ReadonlyArray<{
  readonly tab: Tab
  readonly href: string
  readonly label: string
  readonly icon: IconNode
}> = [
  { tab: "Recipes", href: "/", label: "Recipes", icon: ChefHat },
  {
    tab: "Groceries",
    href: "/groceries",
    label: "Grocery",
    icon: ShoppingCart,
  },
  { tab: "Plan", href: "/plan", label: "Meal Plan", icon: Calendar },
  { tab: "Menus", href: "/menus", label: "Menus", icon: BookOpen },
]

// Recipe pages belong to the Recipes tab and a menu to the Menus tab, so the
// tab stays lit while one is open.
const tabOf = (route: AppRoute): Tab | undefined => {
  switch (route._tag) {
    case "Recipes":
    case "Recipe":
    case "AddRecipe":
    case "EditRecipe":
      return "Recipes"
    case "Groceries":
      return "Groceries"
    case "Plan":
      return "Plan"
    case "Menus":
    case "Menu":
      return "Menus"
    default:
      return undefined
  }
}

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ClickedHome: {},
  ClickedSettings: {},
})

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    // The tab icon hops on navigation, not on the first paint
    navigated: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  init: ($) => ({
    route: $.props.route,
    navigated: false,
  }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route, navigated: true }),
    ClickedHome: ($) =>
      $.run(Router.push(AppRoute, AppRoute.Recipes()).pipe(Command.asNoop)),
    ClickedSettings: ($) =>
      $.run(Router.push(AppRoute, AppRoute.Settings()).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route }),
    ),
  ],
  head: () => [
    Head.titleTemplate((title) => `${title} · Cheffect`),
    Head.title("Cheffect"),
    HtmlHead.lang("en"),
  ],
  view: (h, model) => {
    const current = tabOf(model.route)
    return h.div(
      // Top bar. On phones: the wordmark and two actions. On desktops the
      // tab bar's links move up here, set in the display face like the
      // running heads of a cookbook, and the bar stays while pages scroll
      h.header.class("bg-background sticky top-0 z-10").children(
        h.div.class("page-wide py-3 md:h-16 md:py-0").children(
          h.div
            .class("flex h-full items-center justify-between gap-6")
            .children(
              h.button
                .class("group flex items-center gap-2 cursor-pointer")
                .attr("type", "button")
                .on("click", AppMessage.ClickedHome())
                .children(
                  Icon(h, ChefHat, {
                    class:
                      "w-6 h-6 text-primary origin-bottom motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-spring motion-safe:group-hover:-rotate-12 motion-safe:group-active:-rotate-12",
                    strokeWidth: 1.75,
                  }),
                  h.h1
                    .class(
                      "font-display text-2xl font-semibold leading-none tracking-tight",
                    )
                    .children("Cheffect"),
                ),
              h.nav
                .attr("aria-label", "Primary")
                .class(
                  "hidden md:flex items-center gap-0.5 lg:gap-1 flex-1 ml-2 lg:ml-4",
                )
                .children(
                  tabs.map(({ tab, href, label }) =>
                    h.a
                      .key(tab)
                      .attr("href", href)
                      .attr(
                        "aria-current",
                        current === tab ? "page" : undefined,
                      )
                      .class(
                        "inline-flex h-9 items-center rounded-full px-3 lg:px-3.5 font-display text-[17px] font-medium tracking-tight whitespace-nowrap transition-colors",
                        current === tab
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                      )
                      .children(label),
                  ),
                ),
              h.div.class("flex items-center gap-3").children(
                h.button
                  .attr("type", "button")
                  .attr("aria-label", "Settings")
                  .class(
                    buttonClass(
                      { variant: "ghost" },
                      "p-2 md:size-10 md:rounded-full",
                    ),
                  )
                  .on("click", AppMessage.ClickedSettings())
                  .children(Icon(h, Settings)),
                AddRecipeButton(h, { key: "add-recipe" }),
              ),
            ),
        ),
      ),
      h.main(
        // Each screen fades in; opacity only, so scroll restoration and the
        // sticky headers are untouched. Keyed by path, so a new page mounts
        // fresh and a search change updates the page in place
        h.div
          .key(AppRoute.printPath(model.route))
          .class(
            "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200",
          )
          .children(
            AppRoute.match(model.route, {
              Recipes: (route) =>
                RecipesPage(h, { key: "recipes", props: { route } }),
              Recipe: ({ params }) =>
                RecipePage(h, { key: "recipe", props: { id: params.id } }),
              AddRecipe: () => AddRecipePage(h, { key: "add" }),
              EditRecipe: ({ params }) =>
                EditRecipePage(h, { key: params.id, props: { id: params.id } }),
              Import: (route) =>
                ImportPage(h, { key: "import", props: { route } }),
              Groceries: () => GroceriesPage(h, { key: "groceries" }),
              Plan: () => PlanPage(h, { key: "plan" }),
              Menus: () => MenusPage(h, { key: "menus" }),
              Menu: ({ params }) =>
                MenuPage(h, { key: "menu", props: { id: params.id } }),
              Settings: () => SettingsPage(h, { key: "settings" }),
              NotFound: () => NotFoundPage(h, { key: "not-found" }),
            }),
          ),
        Toaster(h, { key: "toaster" }),
        QuickSearch(h, { key: "quick-search" }),
        AiChat(h, { key: "ai-chat" }),
        JoinLinkPrompt(h, { key: "join-link" }),
        DatabaseBlocked(h, { key: "database-blocked" }),
        MealPlanWeekReader(h, { key: "meal-plan-week" }),
      ),
      // Bottom tab bar, phones only
      h.nav
        .attr("aria-label", "Tabs")
        .class(
          "fixed bottom-0 left-0 right-0 bg-card border-t border-border px-2 pt-1 nav-pb md:hidden",
          model.navigated && "nav-animated",
        )
        .children(
          h.div.class("flex justify-around").children(
            tabs.map(({ tab, href, label, icon }) =>
              h.a
                .key(tab)
                .attr("href", href)
                .attr("aria-current", current === tab ? "page" : undefined)
                .attr("data-status", current === tab ? "active" : undefined)
                .class(
                  "flex flex-col items-center gap-1 py-2 px-4 transition-colors",
                  current === tab
                    ? "text-primary"
                    : "text-muted-foreground active:text-foreground",
                )
                .children(
                  Icon(h, icon, { class: "w-6 h-6", strokeWidth: 1.75 }),
                  h.span.class("text-xs font-semibold").children(label),
                ),
            ),
          ),
        ),
    )
  },
})

/**
 * The app's services and background work live as long as the root, so it
 * provides them. Every page names the services it reads in its own provides
 * and gets these instances.
 */
export const App = AppNoDeps.pipe(
  // A store that can't open is a defect: nothing below could load without it
  Component.provide(
    AppLifetime.pipe(Layer.provideMerge(AppServices), Layer.orDie),
  ),
)
