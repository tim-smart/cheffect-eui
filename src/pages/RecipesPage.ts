import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { SortBy, SortByValue } from "#domain/Recipe"
import { SearchRecipes } from "#queries/recipes/SearchRecipes"
import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Menu } from "@effect/ui-kit"
import { Html, HtmlSubscription } from "@effect/ui/html"
import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowDownWideNarrow, Check, ChefHat, Search, X } from "lucide"
import { RecipeTile } from "../recipes/components/Tiles.ts"
import { recipeSortBySetting } from "../recipes/services/runtime.ts"
import { AppRoute } from "../routes.ts"

export class SetRecipeSortBy extends Command.Service<SetRecipeSortBy>()(
  "recipes/SetRecipeSortBy",
  { args: { sortBy: SortByValue } },
) {
  static readonly layer = this.toLayer(({ sortBy }) =>
    recipeSortBySetting.set(sortBy),
  )
}

const RecipesRoute = AppRoute.subset(["Recipes"])

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

/** Where the quick search shortcut is told, for keyboards */
export const quickSearchShortcut = isMac ? "⌘K" : "Ctrl K"

export const RecipesPageMessage = UiSchema.TaggedEnum({
  ChangedSearch: { text: Schema.String },
  ClickedClearSearch: {},
  RequestedOpenSort: {},
  RequestedCloseSort: {},
  PickedSort: { sortBy: SortByValue },
  FailedPhoto: { id: Schema.String },
})

export const RecipesPageNoDeps = Html.component({
  name: "RecipesPage",
  // The search lives in the URL (`?q=`), so the Model holds no draft of it
  props: Schema.Struct({ route: RecipesRoute }),
  model: Schema.Struct({
    sortOpen: Schema.Boolean,
    failedPhotos: Schema.Array(Schema.String),
  }),
  message: RecipesPageMessage,
  queries: {
    recipes: {
      query: SearchRecipes,
      args: ({ props }) => ({ query: props.route.search.q ?? "" }),
      // The list follows the EventLog; there's nothing to gain from saving
      // every recipe into history
      restore: false,
    },
  },
  restore: (model) => ({ ...model, sortOpen: false }),
}).make({
  init: () => ({ sortOpen: false, failedPhotos: [] }),
  update: {
    ChangedSearch: ($, { text }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          q: text === "" ? undefined : text,
        }).pipe(Command.asNoop),
      ),
    ClickedClearSearch: ($) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, { q: undefined }).pipe(
          Command.asNoop,
        ),
      ),
    RequestedOpenSort: ($) => $.evolve({ sortOpen: true }),
    RequestedCloseSort: ($) => $.evolve({ sortOpen: false }),
    PickedSort: ($, { sortBy }) =>
      $.evolve({ sortOpen: false }).run(SetRecipeSortBy.make({ sortBy })),
    FailedPhoto: ($, { id }) =>
      $.model.failedPhotos.includes(id)
        ? $.model
        : $.evolve({ failedPhotos: (ids) => [...ids, id] }),
  },
  head: () => [Head.title("Recipes")],
  subscriptions: ({ props }) => [
    // Escape in the search clears it, as the field's ✕ does
    (props.route.search.q ?? "") !== "" &&
      HtmlSubscription.shortcuts([
        {
          key: "Escape",
          message: RecipesPageMessage.ClickedClearSearch(),
          whileTyping: true,
        },
      ]),
  ],
  view: (h, model) => {
    const query = h.props.route.search.q ?? ""
    const result = h.queries.recipes
    const sortBy = AsyncResult.isSuccess(result)
      ? result.value.sortBy
      : undefined

    const searchField = h.div.class("relative flex-1").children(
      Icon(h, Search, {
        class:
          "absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground w-4 h-4 pointer-events-none",
      }),
      h.input
        .attrs({
          type: "search",
          placeholder: "Search recipes...",
          "aria-label": "Search recipes",
          enterkeyhint: "search",
        })
        .value(query)
        .on("input", ({ value }) =>
          RecipesPageMessage.ChangedSearch({ text: value }),
        )
        .class(
          "peer w-full pl-10 h-11 bg-card rounded-full border border-input px-3 text-base md:text-sm outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] [&::-webkit-search-cancel-button]:appearance-none",
          query !== "" ? "pr-9" : "pointer-fine:pr-20",
        ),
      query === ""
        ? h.kbd
            .attr("aria-hidden", "true")
            .class(
              "pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 hidden pointer-fine:inline-flex h-5 items-center rounded-md border border-border px-1.5 font-sans text-[11px] font-medium leading-none text-muted-foreground peer-focus:hidden",
            )
            .children(quickSearchShortcut)
        : h.button
            .attr("type", "button")
            .attr("aria-label", "Clear search")
            .class(
              "absolute right-1 top-1/2 -translate-y-1/2 p-2 text-muted-foreground hover:text-foreground cursor-pointer motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-50 motion-safe:duration-200",
            )
            .on("click", RecipesPageMessage.ClickedClearSearch())
            .children(Icon(h, X, { class: "w-4 h-4" })),
    )

    const sortMenu = Menu(h, {
      props: {
        open: model.sortOpen,
        items: SortBy.map(({ label, value }) => ({
          value,
          label,
          checked: sortBy === value,
        })),
      },
      onEmit: {
        RequestedOpen: () => RecipesPageMessage.RequestedOpenSort(),
        RequestedClose: () => RecipesPageMessage.RequestedCloseSort(),
        Picked: ({ value }) => {
          const picked = SortBy.find((option) => option.value === value)
          return picked === undefined
            ? undefined
            : RecipesPageMessage.PickedSort({ sortBy: picked.value })
        },
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div(
          menu
            .trigger({ element: h.button })
            .attr("aria-label", "Sort recipes")
            .class(
              buttonClass(
                { variant: "outline", size: "sm" },
                "size-11 rounded-full bg-card shadow-none",
              ),
            )
            .children(Icon(h, ArrowDownWideNarrow)),
          menu
            .positioner(h.div)
            .class("z-50")
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-40 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  SortBy.map(({ label, value }) =>
                    menu
                      .checkboxItem({ element: h.div, value })
                      .key(value)
                      .class(
                        "relative flex cursor-default select-none items-center gap-2 rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                      )
                      .children(
                        h.span
                          .class(
                            "absolute left-2 flex h-3.5 w-3.5 items-center justify-center",
                          )
                          .children(
                            menu
                              .checkboxItemIndicator({ element: h.span, value })
                              ?.children(Icon(h, Check, { class: "size-4" })),
                          ),
                        label,
                      ),
                  ),
                ),
            ),
        ),
    })

    return h.div.class("page-wide pt-3 md:pt-6 pb-content!").children(
      // The title and count share a row with the search on desktops; on
      // phones the search drops to its own row
      h.div
        .class("mb-5 md:mb-8 flex flex-wrap items-center gap-y-4 md:min-h-11")
        .children(
          h.div
            .class("flex flex-1 md:flex-none items-baseline")
            .children(
              h.h2
                .class(
                  "font-display text-[32px] font-medium leading-none tracking-tight",
                )
                .children("Recipes"),
              AsyncResult.isSuccess(result) &&
                h.span
                  .class(
                    "ml-auto md:ml-4 text-sm text-muted-foreground tabular-nums",
                  )
                  .children(
                    `${result.value.recipes.length} ${query !== "" ? "matching" : "saved"}`,
                  ),
            ),
          h.div
            .class("basis-full md:basis-auto md:ml-auto md:w-full md:max-w-md")
            .children(
              h.div.class("flex gap-2").children(searchField, sortMenu),
            ),
        ),
      h.div.class("space-y-4").children(
        AsyncResult.match(result, {
          onInitial: () =>
            h.div
              .class(
                "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 md:gap-x-5 gap-y-4",
              )
              .children(
                [0, 1, 2, 3].map((i) =>
                  h.div
                    .key(String(i))
                    .class(
                      "aspect-[4/3] rounded-xl bg-muted motion-safe:animate-pulse",
                      i === 3 && "hidden md:block",
                    ),
                ),
              ),
          onFailure: () =>
            h.p
              .class("text-center py-16 text-muted-foreground")
              .children("The recipes couldn't be loaded."),
          onSuccess: ({ value }) =>
            value.recipes.length === 0
              ? h.div
                  .class(
                    "text-center py-16 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:duration-500",
                  )
                  .children(
                    Icon(h, ChefHat, {
                      class: "w-16 h-16 text-muted-foreground/50 mx-auto mb-4",
                    }),
                    h.h3
                      .class("text-lg font-medium mb-2")
                      .children("No recipes found"),
                    h.p
                      .class("text-muted-foreground mb-6 px-4")
                      .children(
                        query !== ""
                          ? "Try adjusting your search terms"
                          : "Start by adding your first recipe",
                      ),
                    h.a
                      .attr("href", "/add")
                      .class(buttonClass())
                      .children("Add recipe"),
                  )
              : h.div
                  .class(
                    "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 md:gap-x-5 gap-y-4 md:gap-y-6",
                  )
                  .children(
                    value.recipes.map((recipe) =>
                      h.div.key(recipe.idString).children(
                        RecipeTile(h, recipe, {
                          photoFailed: model.failedPhotos.includes(
                            recipe.idString,
                          ),
                          onPhotoError: RecipesPageMessage.FailedPhoto({
                            id: recipe.idString,
                          }),
                        }),
                      ),
                    ),
                  ),
        }),
      ),
    )
  },
})

export const RecipesPage = RecipesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SearchRecipes.layer, SetRecipeSortBy.layer)),
)
