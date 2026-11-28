import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import {
  dialogBackdropClass,
  dialogPopupClass,
  dialogViewportClass,
} from "#components/ui/dialog"
import { checkboxClass } from "#components/ui/input"
import { Recipe } from "#domain/Recipe"
import { GroceryAddLists } from "#queries/groceries/GroceryAddLists"
import { Command, Component, UiSchema } from "@effect/ui"
import { Checkbox, Dialog, Menu } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Effect, HashSet, Layer, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronDown, Plus, ShoppingCart, X } from "lucide"
import { checkedIngredients } from "../../recipes/services/runtime.ts"
import {
  groceryCandidates,
  selectedGroceryItems,
} from "../services/candidates.ts"
import { inPantryStream } from "../services/groceries.ts"
import { addToGroceries } from "../services/runtime.ts"

type AddServices = Effect.Services<ReturnType<typeof addToGroceries>>
type PantryServices = Stream.Services<typeof inPantryStream>
const ticked = (recipe: Recipe) =>
  checkedIngredients.get().get(recipe.idString) ?? HashSet.empty<string>()
const currentGroups = (recipes: ReadonlyArray<Recipe>) =>
  inPantryStream.pipe(
    Stream.runHead,
    Effect.map((inPantry) =>
      groceryCandidates(recipes, {
        inPantry: Option.getOrElse(inPantry, () => () => false),
        ticked,
      }),
    ),
    Effect.orDie,
  )
export const GroceryCandidateRow = Schema.Struct({
  key: Schema.String,
  quantity: Schema.NullOr(Schema.String),
  name: Schema.String,
  reason: Schema.NullOr(Schema.Literals(["pantry", "ticked"])),
})
export type GroceryCandidateRow = typeof GroceryCandidateRow.Type
export const GroceryCandidateSection = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  candidates: Schema.Array(GroceryCandidateRow),
})
export type GroceryCandidateSection = typeof GroceryCandidateSection.Type
/** What the recipes would add, worked out with the pantry and the ticked
 * ingredients as they are now */
export class LoadGroceryCandidates extends Command.Service<LoadGroceryCandidates>()(
  "groceries/LoadGroceryCandidates",
  {
    args: { recipes: Schema.Array(Recipe) },
    success: Schema.Array(GroceryCandidateSection),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<PantryServices>(),
      (context) =>
        ({ recipes }) =>
          currentGroups(recipes).pipe(
            Effect.map((groups) =>
              groups.map((group) => ({
                key: group.key,
                title: group.recipe.title,
                candidates: group.candidates.map(
                  ({ key, ingredient, reason }) => ({
                    key,
                    quantity: ingredient.quantityWithUnit,
                    name: ingredient.name,
                    reason,
                  }),
                ),
              })),
            ),
            Effect.provideContext(context),
          ),
    ),
  )
}
/** Adds the picked ingredients to `list`, merged into what's there, then
 * waits three seconds so the button can show it worked */
export class AddRecipeIngredientsToGroceries extends Command.Service<AddRecipeIngredientsToGroceries>()(
  "groceries/AddRecipeIngredientsToGroceries",
  {
    args: {
      recipes: Schema.Array(Recipe),
      keys: Schema.Array(Schema.String),
      list: Schema.NullOr(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<PantryServices | AddServices>(),
      (context) =>
        ({ recipes, keys, list }) =>
          currentGroups(recipes).pipe(
            Effect.flatMap((groups) =>
              addToGroceries(selectedGroceryItems(groups, new Set(keys), list)),
            ),
            Effect.ignore({ log: true }),
            // The button shows its tick until this returns
            Effect.andThen(Effect.sleep("3 seconds")),
            Effect.provideContext(context),
          ),
    ),
  )
}
const listLabel = (list: string | null) => list ?? "Grocery list"

// The menu's values are strings, so the default list goes by ""
const listValue = (list: string | null) => list ?? ""

const reasonLabel = {
  pantry: "In pantry",
  ticked: "Ticked off",
} as const

export const AddToGroceriesButtonProps = Schema.Struct({
  recipes: Schema.Array(Recipe),
})

export const AddToGroceriesButtonModel = Schema.Struct({
  open: Schema.Boolean,
  listMenuOpen: Schema.Boolean,
  list: Schema.NullOr(Schema.String),
  /** Worked out once as the dialog opens, so the list holds still while the
   * user picks; `null` until then */
  groups: Schema.NullOr(Schema.Array(GroceryCandidateSection)),
  selected: Schema.Array(Schema.String),
  /** Adds still showing their tick on the button */
  adding: Schema.Int,
})

export const AddToGroceriesButtonMessage = UiSchema.TaggedEnum({
  RequestedOpenDialog: {},
  RequestedCloseDialog: {},
  CompletedLoadCandidates: { groups: Schema.Array(GroceryCandidateSection) },
  ToggledCandidate: { key: Schema.String, checked: Schema.Boolean },
  ClickedSelectAll: {},
  RequestedOpenListMenu: {},
  RequestedCloseListMenu: {},
  PickedList: { value: Schema.String },
  SubmittedForm: {},
  CompletedAdd: {},
})
const Message = AddToGroceriesButtonMessage

const allKeys = (groups: ReadonlyArray<GroceryCandidateSection>) =>
  groups.flatMap((group) => group.candidates.map(({ key }) => key))

/**
 * A button that opens a dialog to pick which of the recipes' ingredients go
 * on a grocery list. Pantry items and ingredients ticked off on a recipe
 * start unselected. The button shows a tick for a moment after adding.
 */
export const AddToGroceriesButtonNoDeps = Html.component({
  name: "AddToGroceriesButton",
  props: AddToGroceriesButtonProps,
  model: AddToGroceriesButtonModel,
  message: AddToGroceriesButtonMessage,
  queries: {
    lists: { query: GroceryAddLists, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => ({
    open: false,
    listMenuOpen: false,
    list: null,
    groups: null,
    selected: [],
    adding: 0,
  }),
  update: {
    RequestedOpenDialog: ($) =>
      $.evolve({ open: true, groups: null, selected: [] }).run(
        LoadGroceryCandidates.make({ recipes: $.props.recipes }).pipe(
          Command.map((groups) => Message.CompletedLoadCandidates({ groups })),
        ),
      ),
    RequestedCloseDialog: ($) => $.evolve({ open: false, listMenuOpen: false }),
    CompletedLoadCandidates: ($, { groups }) =>
      $.evolve({
        groups,
        selected: groups.flatMap((group) =>
          group.candidates
            .filter((candidate) => candidate.reason === null)
            .map(({ key }) => key),
        ),
      }),
    ToggledCandidate: ($, { key, checked }) =>
      $.evolve({
        selected: (selected) =>
          checked
            ? selected.includes(key)
              ? selected
              : [...selected, key]
            : selected.filter((k) => k !== key),
      }),
    ClickedSelectAll: ($) => {
      const all = allKeys($.model.groups ?? [])
      return $.evolve({
        selected: $.model.selected.length === all.length ? [] : all,
      })
    },
    RequestedOpenListMenu: ($) => $.evolve({ listMenuOpen: true }),
    RequestedCloseListMenu: ($) => $.evolve({ listMenuOpen: false }),
    PickedList: ($, { value }) =>
      $.evolve({ list: value === "" ? null : value, listMenuOpen: false }),
    SubmittedForm: ($) =>
      $.model.selected.length === 0
        ? $.model
        : $.evolve({
            open: false,
            listMenuOpen: false,
            adding: (n) => n + 1,
          }).run(
            AddRecipeIngredientsToGroceries.make({
              recipes: $.props.recipes,
              keys: $.model.selected,
              list: $.model.list,
            }).pipe(Command.map(() => Message.CompletedAdd())),
          ),
    CompletedAdd: ($) => $.evolve({ adding: (n) => Math.max(0, n - 1) }),
  },
  view: (h, model) => {
    const hasIngredients = h.props.recipes.some((recipe) =>
      recipe.ingredients.some((group) => group.ingredients.length > 0),
    )
    const lists = AsyncResult.isSuccess(h.queries.lists)
      ? h.queries.lists.value
      : [null]
    const groups = model.groups
    const total = groups === null ? 0 : allKeys(groups).length
    const selectedCount = model.selected.length
    const allSelected = selectedCount === total

    const listPicker =
      lists.length > 1
        ? Menu(h, {
            key: "lists",
            props: {
              open: model.listMenuOpen,
              align: "start",
              items: lists.map((name) => ({
                value: listValue(name),
                label: listLabel(name),
                checked: name === model.list,
              })),
            },
            onEmit: {
              RequestedOpen: () => Message.RequestedOpenListMenu(),
              RequestedClose: () => Message.RequestedCloseListMenu(),
              Picked: ({ value }) => Message.PickedList({ value }),
              Highlighted: () => undefined,
              RequestedQuery: () => undefined,
              Settled: () => undefined,
            },
            view: (menu) =>
              h.span.class("flex min-w-0").children(
                menu
                  .trigger({ element: h.button })
                  .attr("type", "button")
                  .class(
                    "flex items-center gap-1 min-w-0 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 cursor-pointer",
                  )
                  .children(
                    h.span.class("truncate").children(listLabel(model.list)),
                    Icon(h, ChevronDown, {
                      class: "size-5 shrink-0 text-muted-foreground",
                    }),
                  ),
                menu
                  .positioner(h.div)
                  .class("z-50")
                  .children(
                    menu
                      .popup(h.div)
                      .class(
                        "min-w-[8rem] rounded-md border border-border bg-popover p-1 font-sans text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                      )
                      .children(
                        menu.radioGroup(h.div).children(
                          lists.map((name) =>
                            menu
                              .radioItem({
                                element: h.div,
                                value: listValue(name),
                              })
                              .key(listValue(name))
                              .class(
                                "relative flex cursor-default select-none items-center rounded-sm py-1.5 pr-2 pl-8 text-sm font-normal tracking-normal outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                              )
                              .children(
                                h.span
                                  .class(
                                    "absolute left-2 flex size-3.5 items-center justify-center",
                                  )
                                  .children(
                                    menu
                                      .radioItemIndicator({
                                        element: h.span,
                                        value: listValue(name),
                                      })
                                      ?.class(
                                        "size-2 rounded-full bg-current",
                                      ) ?? null,
                                  ),
                                listLabel(name),
                              ),
                          ),
                        ),
                      ),
                  ),
              ),
          })
        : h.span.class("truncate").children(listLabel(model.list))

    const candidateList = (groups: ReadonlyArray<GroceryCandidateSection>) =>
      h.form
        .class("contents")
        .on("submit", Message.SubmittedForm())
        .children(
          h.div.class("flex flex-col min-h-0 -mx-6").children(
            h.div.class("flex items-center justify-between px-6 pb-2").children(
              h.span
                .class("text-sm text-muted-foreground tabular-nums")
                .children(`${selectedCount} of ${total} selected`),
              h.button
                .attr("type", "button")
                .class(buttonClass({ variant: "ghost", size: "sm" }, "-mr-3"))
                .on("click", Message.ClickedSelectAll())
                .children(allSelected ? "Deselect all" : "Select all"),
            ),
            h.div
              .class(
                "overflow-y-auto overscroll-contain border-y border-border px-6",
              )
              .children(
                groups.map((group) => {
                  const showTitle = groups.length > 1
                  return h.section
                    .key(group.key)
                    .class(showTitle ? "pb-2" : "py-2")
                    .children(
                      showTitle &&
                        // Stays at the top of the list while its rows scroll under it
                        h.h3
                          .class(
                            "sticky top-0 z-10 bg-background font-medium text-sm pt-3 pb-2 border-b border-border",
                          )
                          .children(group.title),
                      h.div.class("divide-y divide-border").children(
                        group.candidates.map((candidate) => {
                          const checked = model.selected.includes(candidate.key)
                          return h.label
                            .key(candidate.key)
                            .class(
                              "flex items-start gap-3 py-2.5 active:bg-muted transition-colors cursor-default",
                            )
                            .children(
                              Checkbox(h, {
                                key: candidate.key,
                                props: { checked },
                                onEmit: {
                                  Toggled: ({ checked }) =>
                                    Message.ToggledCandidate({
                                      key: candidate.key,
                                      checked,
                                    }),
                                },
                                view: (checkbox) =>
                                  checkbox
                                    .root(h.button)
                                    .attr("type", "button")
                                    .class(
                                      checkboxClass(
                                        "mt-[0.2em] size-[18px] rounded-full",
                                      ),
                                    )
                                    .children(
                                      checked &&
                                        checkbox
                                          .indicator(h.span)
                                          .class(
                                            "flex items-center justify-center text-current motion-safe:animate-tick-pop",
                                          )
                                          .children(
                                            Icon(h, Check, {
                                              class: "size-3.5",
                                            }),
                                          ),
                                    ),
                              }),
                              // Quantity first, as on the recipe page
                              h.span
                                .class(
                                  "flex-1 min-w-0 transition-colors duration-300",
                                  !checked && "text-muted-foreground",
                                )
                                .children(
                                  candidate.quantity === null
                                    ? candidate.name
                                    : `${candidate.quantity} ${candidate.name}`,
                                ),
                              candidate.reason !== null &&
                                h.span
                                  .class(
                                    "text-xs text-muted-foreground mt-[0.35em] shrink-0",
                                  )
                                  .children(reasonLabel[candidate.reason]),
                            )
                        }),
                      ),
                    )
                }),
              ),
          ),
          // As much room above the button as below it
          h.div
            .class(
              "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end pt-2",
            )
            .children(
              h.button
                .attr("type", "submit")
                .attr("autofocus", "")
                .disabled(selectedCount === 0)
                .class(buttonClass({}))
                .children(
                  selectedCount === 1
                    ? "Add 1 item"
                    : `Add ${selectedCount} items`,
                ),
            ),
        )

    return Dialog(h, {
      props: { open: model.open },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpenDialog(),
        RequestedClose: () => Message.RequestedCloseDialog(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.span.class("contents").children(
          dialog
            .trigger(h.button)
            .attr("type", "button")
            .attr("title", "Add to grocery list")
            .attr("aria-label", "Add to grocery list")
            .disabled(!hasIngredients)
            .class(
              buttonClass({ variant: "outline", size: "sm" }, "gap-0 px-2!"),
            )
            .children(
              model.adding > 0
                ? Icon(h, Check, {
                    class: "size-3! mt-px motion-safe:animate-tick-pop",
                  })
                : Icon(h, Plus, { class: "size-3! mt-px" }),
              Icon(h, ShoppingCart),
            ),
          dialog.portal(h.dialog)?.children(
            dialog.backdrop(h.div)?.class(dialogBackdropClass),
            dialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                // Less padding on top, as the title's line height and the
                // close button's row already add room above the title
                dialog
                  .popup(h.div)
                  .class(
                    dialogPopupClass(
                      "w-[calc(100%-2rem)] max-w-sm max-h-[85dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] rounded-2xl pt-4",
                    ),
                  )
                  .children(
                    // The close button shares the title's row, so the two line up
                    h.div
                      .class("flex flex-row items-center gap-2 text-left")
                      .children(
                        dialog
                          .title(h.h2)
                          .class(
                            "flex flex-1 items-center gap-[0.3em] min-w-0 font-display text-[22px] font-medium tracking-tight",
                          )
                          .children(
                            h.span.class("shrink-0").children("Add to"),
                            listPicker,
                          ),
                        dialog
                          .close(h.button)
                          .attr("type", "button")
                          .attr("aria-label", "Close")
                          .class(
                            buttonClass(
                              { variant: "ghost", size: "icon" },
                              // The cross itself, not the button around it, sits on the content edge
                              "-mr-3 shrink-0 text-muted-foreground [&_svg]:size-5",
                            ),
                          )
                          .children(Icon(h, X)),
                      ),
                    // The selection starts from the pantry, so it waits for it
                    groups === null ? null : candidateList(groups),
                  ),
              ),
          ) ?? null,
        ),
    })
  },
})

export const AddToGroceriesButton = AddToGroceriesButtonNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GroceryAddLists.layer,
      LoadGroceryCandidates.layer,
      AddRecipeIngredientsToGroceries.layer,
    ),
  ),
)
