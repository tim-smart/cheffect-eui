import { Icon } from "#components/Icon"
import { dialogBackdropClass } from "#components/ui/dialog"
import type { Recipe } from "#domain/Recipe"
import { SearchRecipes } from "#queries/recipes/SearchRecipes"
import { Command, Component, Router, UiSchema } from "@effect/ui"
import { Combobox, Dialog } from "@effect/ui-kit"
import { Html, HtmlSubscription } from "@effect/ui/html"
import { Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChefHat, Search } from "lucide"
import { cn } from "../../lib/utils.ts"
import { AppRoute } from "../../routes.ts"
import { recipeMeta } from "./Tiles.ts"

// -----------------------------------------------------------------------------
// Closing from elsewhere
// -----------------------------------------------------------------------------

const closeListeners = new Set<() => void>()
/**
 * Closes the chat, keeping its draft and conversation, such as when the quick
 * search opens a page the chat would cover.
 */
export class CloseAiChat extends Command.Service<CloseAiChat>()(
  "aiChat/CloseAiChat",
) {
  static readonly layer = this.toLayer(() =>
    Effect.sync(() => closeListeners.forEach((listener) => listener())),
  )
}

// ⌘K on Apple keyboards, Ctrl+K elsewhere. Ctrl+K on a Mac deletes to the
// end of the line in text fields, so it is left to do that. Apple keyboards
// are told apart as the chat's ⌘J does
const isApple =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)

/** The shortcut as this keyboard writes it, for hints */
export const quickSearchShortcut = isApple ? "⌘K" : "Ctrl+K"

// Enough to find a recipe by name; a broader query narrows rather than scrolls
const recipeLimit = 50

const QuickSearchMessage = UiSchema.TaggedEnum({
  PressedShortcut: {},
  RequestedClose: {},
  UpdatedQuery: { query: Schema.String },
  PickedRecipe: { id: Schema.String },
  FailedPhoto: { id: Schema.String },
  Highlighted: { id: Schema.NullOr(Schema.String) },
  SubmittedSearch: {},
})

const QuickSearchDef = Html.component({
  name: "QuickSearch",
  model: Schema.Struct({
    open: Schema.Boolean,
    query: Schema.String,
    // Set when a result is picked: the focus belongs to the page being
    // opened, not to the one being left
    navigating: Schema.Boolean,
    // The result the arrow keys or the pointer are on. Until there is one,
    // the first result stands in, as Enter opens it
    highlighted: Schema.NullOr(Schema.String),
    // Photos that failed to load show the recipe's initial instead
    failedPhotos: Schema.Array(Schema.String),
  }),
  message: QuickSearchMessage,
  queries: {
    recipes: {
      query: SearchRecipes,
      args: ({ model }) => ({ query: model.query }),
      restore: false,
    },
  },
  restore: false,
})

const recipeResult = QuickSearchDef.fragment(
  (h, recipe: Recipe, failedPhotos: ReadonlyArray<string>) => {
    const meta = recipeMeta(recipe)
    // By code point, so an emoji at the front stays whole
    const initial = [...recipe.title.trim()][0]?.toUpperCase() ?? ""
    const photo =
      recipe.imageUrl !== null && !failedPhotos.includes(recipe.idString)
    return [
      // The photo, or the recipe's initial as on its tile
      h.div
        .class("relative size-10 shrink-0 overflow-hidden rounded-md bg-muted")
        .children(
          photo
            ? h.img
                .attrs({ src: recipe.imageUrl ?? "", alt: "", loading: "lazy" })
                .class("absolute inset-0 h-full w-full object-cover")
                .on(
                  "error",
                  QuickSearchMessage.FailedPhoto({ id: recipe.idString }),
                )
            : h.div
                .attr("aria-hidden", "true")
                .class(
                  "absolute inset-0 flex items-center justify-center bg-primary-muted text-primary/80",
                )
                .children(
                  initial
                    ? h.span
                        .class("font-display text-lg font-medium leading-none")
                        .children(initial)
                    : Icon(h, ChefHat, { class: "size-4 opacity-60" }),
                ),
        ),
      h.div
        .class("min-w-0 flex-1")
        .children(
          h.div.class("truncate font-medium").children(recipe.title),
          meta.length > 0 &&
            h.div
              .class("truncate text-xs text-muted-foreground tabular-nums")
              .children(meta.join(" · ")),
        ),
    ]
  },
)

const key = <M>(h: Html.H<M>, text: string) =>
  h.kbd
    .class(
      "inline-flex h-5 min-w-5 items-center justify-center rounded border border-border px-1 font-sans text-[11px] leading-none",
    )
    .children(text)

const searchCommand = QuickSearchDef.fragment(
  (h, model: typeof QuickSearchDef.model.Type) => {
    const results = h.queries.recipes
    const recipes = AsyncResult.isSuccess(results)
      ? results.value.recipes.slice(0, recipeLimit)
      : []
    const byId = new Map(recipes.map((recipe) => [recipe.idString, recipe]))
    const items = recipes.map((recipe) => ({
      value: recipe.idString,
      label: recipe.title,
      group: "recipes",
    }))
    return Combobox(h, {
      props: {
        // Inline, the list always shows; closed, Escape goes to the dialog
        open: false,
        inputValue: model.query,
        items,
        filteredItems: items,
        inline: true,
        autoHighlight: true,
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Picked: ({ value }) =>
          typeof value === "string"
            ? QuickSearchMessage.PickedRecipe({ id: value })
            : undefined,
        // Only typing changes the query; a pick closes the search
        RequestedInputValue: ({ inputValue, reason }) =>
          reason === "input-change"
            ? QuickSearchMessage.UpdatedQuery({ query: inputValue })
            : undefined,
        Highlighted: ({ value }) =>
          QuickSearchMessage.Highlighted({ id: value }),
        Settled: () => undefined,
      },
      view: (combobox) =>
        h.div.class("flex flex-col bg-background").children(
          // Enter with no result highlighted submits, and opens the first
          h.form
            .class("flex items-center border-b px-3")
            .on("submit", QuickSearchMessage.SubmittedSearch())
            .children(
              Icon(h, Search, { class: "mr-2 h-4 w-4 shrink-0 opacity-50" }),
              combobox
                .input(h.input)
                .attrs({
                  "aria-label": "Search recipes",
                  placeholder: "Search recipes...",
                })
                .class(
                  "flex h-13 w-full rounded-md bg-transparent py-3 text-base md:text-sm outline-none placeholder:text-muted-foreground",
                ),
            ),
          combobox
            .list(h.div)
            .class(
              "max-h-[min(24rem,60vh)] scroll-py-2 overflow-y-auto overflow-x-hidden overscroll-contain",
            )
            .children(
              combobox
                .empty(h.div)
                .class(
                  "py-10 text-center text-sm text-muted-foreground empty:hidden empty:p-0",
                )
                .children(
                  combobox.items.length === 0 &&
                    AsyncResult.isSuccess(results) &&
                    "No recipes found",
                ),
              combobox.groups.map((group) =>
                combobox
                  .group({ element: h.div, group: group.key ?? "recipes" })
                  .class("overflow-hidden p-2 text-foreground")
                  .children(
                    combobox
                      .groupLabel({
                        element: h.div,
                        group: group.key ?? "recipes",
                      })
                      .class(
                        "px-2 py-1.5 text-xs font-medium text-muted-foreground",
                      )
                      .children("Recipes"),
                    group.items.map(({ value }, index) => {
                      const recipe = byId.get(value)
                      return (
                        recipe !== undefined &&
                        combobox
                          .item({ element: h.div, value })
                          .class(
                            cn(
                              "relative flex cursor-default select-none items-center gap-3 rounded-lg px-2 py-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                              model.highlighted === null &&
                                index === 0 &&
                                "bg-accent text-accent-foreground",
                            ),
                          )
                          .children(recipeResult(h, recipe, model.failedPhotos))
                      )
                    }),
                  ),
              ),
            ),
          h.div
            .attr("aria-hidden", "true")
            .class(
              "hidden pointer-fine:flex items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground",
            )
            .children(
              h.span.children(key(h, "↑"), " ", key(h, "↓"), " to move"),
              h.span.children(key(h, "↵"), " to open"),
              h.span.children(key(h, "esc"), " to close"),
            ),
        ),
    })
  },
)

const pickRecipe = QuickSearchDef.update("PickedRecipe", ($, { id }) =>
  $.evolve({ open: false, navigating: true })
    .run(CloseAiChat.make().pipe(Command.asNoop))
    .run(
      Router.push(AppRoute, AppRoute.Recipe({ params: { id } })).pipe(
        Command.asNoop,
      ),
    ),
)

/**
 * Jumps to a recipe from any screen with ⌘K. The dialog sits over the page,
 * so dismissing it leaves the page as it was and puts the focus back where
 * it was; only picking a result navigates.
 */
export const QuickSearchNoDeps = QuickSearchDef.make({
  init: () => ({
    open: false,
    query: "",
    navigating: false,
    highlighted: null,
    failedPhotos: [],
  }),
  update: {
    // The shortcut closes the search as it opened it. Every search starts
    // empty
    PressedShortcut: ($) =>
      $.model.open
        ? $.evolve({ open: false })
        : $.evolve({
            open: true,
            query: "",
            navigating: false,
            highlighted: null,
          }),
    RequestedClose: ($) => $.evolve({ open: false }),
    UpdatedQuery: ($, { query }) => $.evolve({ query }),
    PickedRecipe: pickRecipe,
    Highlighted: ($, { id }) => $.evolve({ highlighted: id }),
    SubmittedSearch: ($) => {
      const results = $.queries.recipes
      const first = AsyncResult.isSuccess(results)
        ? results.value.recipes[0]
        : undefined
      return first === undefined || $.model.highlighted !== null
        ? $.model
        : pickRecipe($, QuickSearchMessage.PickedRecipe({ id: first.idString }))
    },
    FailedPhoto: ($, { id }) =>
      $.evolve({ failedPhotos: (ids) => [...ids, id] }),
  },
  subscriptions: () => [
    // Not with Shift or Alt, as AltGr is Ctrl+Alt on Windows. Another
    // dialog keeps the key: opening over it would stack modals
    HtmlSubscription.onDocument(
      "keydown",
      ({ key, meta, ctrl, alt, shift, repeat }) =>
        (key === "k" || key === "K") &&
        (isApple ? meta && !ctrl : ctrl && !meta) &&
        !alt &&
        !shift &&
        // a held key would open and close the search on every repeat
        !repeat
          ? QuickSearchMessage.PressedShortcut()
          : undefined,
      { preventDefault: true },
    ),
  ],
  view: (h, model) =>
    Dialog(h, {
      props: { open: model.open, finalFocus: !model.navigating },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => QuickSearchMessage.RequestedClose(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div.class("contents").children(
          dialog.portal(h.dialog)?.children(
            dialog.backdrop(h.div)?.class(dialogBackdropClass),
            dialog
              .viewport(h.div)
              .class(
                "pointer-events-none fixed inset-0 z-50 flex items-start justify-center pt-[12vh]",
              )
              .children(
                dialog
                  .popup(h.div)
                  .class(
                    cn(
                      "pointer-events-auto relative w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-xl border bg-background shadow-lg outline-none",
                      "motion-safe:transition-[opacity,scale,translate] motion-safe:duration-200 data-[starting-style]:-translate-y-2 data-[starting-style]:opacity-0 data-[ending-style]:-translate-y-2 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
                    ),
                  )
                  .children(
                    dialog.title(h.h2).class("sr-only").children("Search"),
                    searchCommand(h, model),
                  ),
              ),
          ),
        ),
    }),
})

export const QuickSearch = QuickSearchNoDeps.pipe(
  Component.provide(Layer.mergeAll(SearchRecipes.layer, CloseAiChat.layer)),
)
