/**
 * The drawer the meal plan and the menus pick a recipe from: a search and
 * the matching recipes, by title. The consumer owns `open`, closes it on
 * `RequestedClose`, and on `Selected` usually closes it too.
 */
import { buttonClass } from "#components/ui/button"
import { inputClass } from "#components/ui/input"
import { Recipe } from "#domain/Recipe"
import { Component, Query, UiSchema } from "@effect/ui"
import { Drawer } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Effect, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RecipeRepo, searchRecipes } from "../services/Repo.ts"
import { recipesStream } from "../services/runtime.ts"
import { RecipeList } from "./List.ts"

/** The saved recipes matching `query`, by title. Follows the EventLog. */
export class PickerRecipes extends Query.StreamService<PickerRecipes>()(
  "recipes/PickerRecipes",
  { args: { query: Schema.String }, success: Schema.Array(Recipe) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<RecipeRepo>(),
      (context) =>
        ({ query }) =>
          recipesStream.pipe(
            Stream.map((recipes) =>
              searchRecipes(recipes, { query, sortBy: "title" }),
            ),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}

export const SelectRecipeDrawerMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { value: Schema.String },
  PressedEnter: {},
  ClickedRecipe: { recipe: Recipe },
  RequestedCloseDrawer: {},
  FailedPhoto: { id: Schema.String },
})

export const SelectRecipeDrawerEvents = UiSchema.TaggedEnum({
  Selected: { recipe: Recipe },
  RequestedClose: {},
})

export const SelectRecipeDrawerNoDeps = Html.component({
  name: "SelectRecipeDrawer",
  props: Schema.Struct({ open: Schema.Boolean }),
  // The search is kept from one opening to the next, as the reference app's
  // was
  model: Schema.Struct({
    query: Schema.String,
    /** The recipes whose photo failed to load, by id string */
    failedPhotos: Schema.Array(Schema.String),
  }),
  message: SelectRecipeDrawerMessage,
  events: SelectRecipeDrawerEvents,
  queries: {
    recipes: {
      query: PickerRecipes,
      args: ({ model }) => ({ query: model.query }),
      restore: false,
    },
  },
}).make({
  init: () => ({ query: "", failedPhotos: [] }),
  update: {
    FailedPhoto: ($, { id }) =>
      $.model.failedPhotos.includes(id)
        ? $.model
        : $.evolve({ failedPhotos: (ids) => [...ids, id] }),
    UpdatedQuery: ($, { value }) => $.evolve({ query: value }),
    // Enter picks the best match, once the results are for what was typed
    PressedEnter: ($) => {
      const result = $.queries.recipes
      const first =
        AsyncResult.isSuccess(result) && !result.waiting
          ? result.value[0]
          : undefined
      return first === undefined
        ? $.model
        : $.emit(SelectRecipeDrawerEvents.Selected({ recipe: first }))
    },
    ClickedRecipe: ($, { recipe }) =>
      $.emit(SelectRecipeDrawerEvents.Selected({ recipe })),
    RequestedCloseDrawer: ($) =>
      $.emit(SelectRecipeDrawerEvents.RequestedClose()),
  },
  view: (h, model) =>
    Drawer(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => SelectRecipeDrawerMessage.RequestedCloseDrawer(),
        Settled: () => undefined,
        Snapped: () => undefined,
      },
      view: (drawer) =>
        h.div.class("contents").children(
          drawer.portal(h.dialog)?.children(
            drawer
              .backdrop(h.div)
              ?.class(
                "fixed inset-0 z-50 bg-black/80 opacity-[calc(1-var(--drawer-swipe-progress,0))] motion-safe:transition-opacity motion-safe:duration-500 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[swiping]:transition-none",
              ),
            drawer
              .popup(h.div)
              .class(
                "fixed inset-x-0 bottom-0 z-50 mt-24 flex max-h-[calc(100dvh-6rem)] flex-col rounded-t-[10px] border bg-background outline-none [transform:translateY(var(--drawer-swipe-movement-y,0px))] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] data-[starting-style]:[transform:translateY(100%)] data-[ending-style]:[transform:translateY(100%)]",
              )
              .children(
                h.div
                  .attr("aria-hidden", "true")
                  .class(
                    "mx-auto mt-4 h-2 w-[100px] shrink-0 rounded-full bg-muted",
                  ),
                h.div
                  .class("mx-auto w-full max-w-md min-h-0 flex flex-col")
                  .children(
                    h.div
                      .class("grid gap-1.5 p-4 text-center sm:text-left")
                      .children(
                        drawer
                          .title(h.h2)
                          .class(
                            "text-lg font-semibold leading-none tracking-tight",
                          )
                          .children("Select a recipe"),
                      ),
                    drawer
                      .content(h.div)
                      .class("px-4 flex flex-col gap-4 min-h-0")
                      .children(
                        drawer
                          .initialFocus(h.input)
                          .attrs({
                            type: "search",
                            placeholder: "Search for recipes",
                            "aria-label": "Search for recipes",
                            enterkeyhint: "go",
                          })
                          .class(inputClass())
                          .value(model.query)
                          .on("input", ({ value }) =>
                            SelectRecipeDrawerMessage.UpdatedQuery({ value }),
                          )
                          .on(
                            "keydown",
                            ({ key }) =>
                              key === "Enter"
                                ? SelectRecipeDrawerMessage.PressedEnter()
                                : undefined,
                            { preventDefault: true },
                          ),
                        h.div
                          .class(
                            "h-80 overflow-y-auto border border-border rounded-lg",
                          )
                          .children(
                            AsyncResult.isSuccess(h.queries.recipes)
                              ? RecipeList(h, h.queries.recipes.value, {
                                  searchQuery: model.query,
                                  rounded: false,
                                  photos: {
                                    failed: model.failedPhotos,
                                    onError: (id) =>
                                      SelectRecipeDrawerMessage.FailedPhoto({
                                        id,
                                      }),
                                  },
                                  onSelect: (recipe) =>
                                    SelectRecipeDrawerMessage.ClickedRecipe({
                                      recipe,
                                    }),
                                })
                              : null,
                          ),
                      ),
                    h.div.class("mt-auto flex flex-col gap-2 p-4").children(
                      drawer
                        .close(h.button)
                        .attr("type", "button")
                        .class(buttonClass({ variant: "outline" }))
                        .children("Cancel"),
                    ),
                  ),
              ),
          ),
        ),
    }),
})

export const SelectRecipeDrawer = SelectRecipeDrawerNoDeps.pipe(
  Component.provide(PickerRecipes.layer),
)
