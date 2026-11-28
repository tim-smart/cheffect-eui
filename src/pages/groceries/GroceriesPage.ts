import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { inputClass } from "#components/ui/input"
import {
  GroceryItem,
  GroceryItemId,
  PANTRY_GROCERY_LIST_NAME,
} from "#domain/GroceryItem"
import { generateUuidBytes, uuidString } from "#domain/Id"
import { IsAiEnabled } from "#queries/ai/IsAiEnabled"
import type { GroceryAisleGroup } from "#queries/groceries/GroceryList"
import { GroceryList } from "#queries/groceries/GroceryList"
import { GroceryNameSuggestions } from "#queries/groceries/GroceryNameSuggestions"
import { Command, Component, Head, UiSchema } from "@effect/ui"
import {
  Autocomplete,
  Combobox,
  makeComboboxFilter,
  Menu,
  SortableList,
} from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { DateTime, Duration, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Check,
  ChevronDown,
  EllipsisVertical,
  GripVertical,
  LoaderCircle,
  Search,
  ShoppingCart,
  SquareArrowRight,
  Trash,
  WandSparkles,
  X,
} from "lucide"
import {
  type EventPayload,
  writeEvent,
  writeEvents,
} from "../../database/services/EventLog.ts"
import { GroceryRow } from "../../groceries/components/GroceryRow.ts"
import { groceryCurrentList } from "../../groceries/services/currentList.ts"
import {
  GroceryAisleOrderEvent,
  GroceryItemEvent,
  IngredientAisleEvent,
} from "../../groceries/services/Events.ts"
import { beautifyGroceries } from "../../groceries/services/groceries.ts"
import {
  addGroceryItems,
  deleteGroceryItems,
} from "../../groceries/services/runtime.ts"
import {
  GroceryServices,
  groceryWriter,
} from "../../groceries/services/write.ts"
import { cn } from "../../lib/utils.ts"

/**
 * Removes the items the page showed, so an item another device added
 * meanwhile survives the clear.
 */
export class ClearGroceryItems extends Command.Service<ClearGroceryItems>()(
  "groceries/ClearGroceryItems",
  { args: { ids: Schema.Array(GroceryItemId) } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ ids }: { readonly ids: ReadonlyArray<GroceryItemId> }) =>
      deleteGroceryItems(ids),
    ),
  )
}
/**
 * Moves the items to `list`: each item's copy, unchecked, and its delete
 * are one batch, so the originals never go without their copies.
 */
export class MoveGroceryItems extends Command.Service<MoveGroceryItems>()(
  "groceries/MoveGroceryItems",
  {
    args: {
      items: Schema.Array(GroceryItem),
      list: Schema.NullOr(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        items,
        list,
      }: {
        readonly items: ReadonlyArray<GroceryItem>
        readonly list: string | null
      }) =>
        Effect.flatMap(DateTime.now, (now) =>
          writeEvents(
            items.flatMap((item): Array<EventPayload> => [
              GroceryItemEvent.set(
                new GroceryItem({
                  ...item,
                  id: GroceryItemId.make(generateUuidBytes()),
                  list,
                  completed: false,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
              GroceryItemEvent.remove({ id: item.id }),
            ]),
          ),
        ),
    ),
  )
}
/** The list the completed items move to from `list` */
export const moveCompletedTarget = (list: string | null) =>
  list === PANTRY_GROCERY_LIST_NAME ? null : PANTRY_GROCERY_LIST_NAME
/** Shows another list on this device; `null` is the default list */
export class SetGroceryCurrentList extends Command.Service<SetGroceryCurrentList>()(
  "groceries/SetGroceryCurrentList",
  { args: { list: Schema.NullOr(Schema.String) } },
) {
  static readonly layer = this.toLayer(({ list }) =>
    groceryCurrentList.set(list),
  )
}
/** Stores a list's aisle order, `aisles` in their new order */
export class ReorderGroceryAisles extends Command.Service<ReorderGroceryAisles>()(
  "groceries/ReorderGroceryAisles",
  {
    args: {
      list: Schema.NullOr(Schema.String),
      aisles: Schema.Array(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        list,
        aisles,
      }: {
        readonly list: string | null
        readonly aisles: ReadonlyArray<string>
      }) =>
        Effect.flatMap(DateTime.now, (updatedAt) =>
          writeEvents(
            aisles.map((aisle, sortOrder) =>
              GroceryAisleOrderEvent.set({
                list,
                aisle,
                sortOrder,
                updatedAt,
              }),
            ),
          ),
        ),
    ),
  )
}
/** Forgets a learned name, so the add field stops suggesting it */
export class ForgetGroceryName extends Command.Service<ForgetGroceryName>()(
  "groceries/ForgetGroceryName",
  { args: { name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ name }: { readonly name: string }) =>
      writeEvent(IngredientAisleEvent.remove({ name })),
    ),
  )
}

const defaultListName = "Grocery list"

// The list picker's values: the default list, a named list, or a list to
// create from what was typed
const defaultListValue = "default"
const listValue = (list: string | null) =>
  list === null ? defaultListValue : `list:${list}`
const createValue = (name: string) => `create:${name}`
const listOfValue = (value: string): string | null =>
  value === defaultListValue ? null : value.slice(value.indexOf(":") + 1)

const listFilter = makeComboboxFilter()

const GroceryAction = Schema.Literals([
  "clear-completed",
  "move-completed",
  "clear-all",
])
const isGroceryAction = Schema.is(GroceryAction)

export const GroceriesPageMessage = UiSchema.TaggedEnum({
  UpdatedDraft: { value: Schema.String },
  RequestedOpenSuggestions: {},
  RequestedCloseSuggestions: {},
  PickedSuggestion: { name: Schema.String },
  SubmittedAddForm: {},
  ClickedForgetSuggestion: { name: Schema.String },
  CompletedAddGroceryItem: { mergedId: Schema.NullOr(Schema.String) },
  CompletedWaitBeforeUnhighlight: { key: Schema.Finite },
  RequestedOpenListPicker: {},
  RequestedCloseListPicker: {},
  RequestedListPickerText: { text: Schema.String },
  PickedList: { value: Schema.NullOr(Schema.String) },
  RequestedOpenActions: {},
  RequestedCloseActions: {},
  PickedAction: { action: GroceryAction },
  ClickedBeautify: {},
  CompletedBeautifyGroceries: {},
  ReorderedAisles: { from: Schema.Finite, to: Schema.Finite },
})

/**
 * Adds a typed-in item to `list`, merged into the item already there under
 * the same name when the quantities add up, and reports which item it went
 * into, so the page can light it up.
 */
export class AddGroceryItem extends Command.Service<AddGroceryItem>()(
  "groceries/AddGroceryItem",
  {
    args: { name: Schema.String, list: Schema.NullOr(Schema.String) },
    success: GroceriesPageMessage,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<GroceryServices>(),
      (context) =>
        ({ name, list }) =>
          Effect.gen(function* () {
            const now = yield* DateTime.now
            const writes = yield* addGroceryItems([
              new GroceryItem({
                id: GroceryItemId.make(generateUuidBytes()),
                list,
                name,
                quantity: null,
                aisle: null,
                recipeIds: null,
                completed: false,
                createdAt: now,
                updatedAt: now,
              }),
            ])
            const merged = writes.find((write) => write.op === "change")
            return GroceriesPageMessage.CompletedAddGroceryItem({
              mergedId: merged === undefined ? null : merged.item.idString,
            })
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.as(
                Effect.logWarning(cause),
                GroceriesPageMessage.CompletedAddGroceryItem({
                  mergedId: null,
                }),
              ),
            ),
            Effect.provideContext(context),
          ),
    ),
  )
}

/**
 * Tidies the shown list: the deterministic pass, then the AI's renames,
 * merges and aisles.
 */
export class BeautifyGroceries extends Command.Service<BeautifyGroceries>()(
  "groceries/BeautifyGroceries",
  { success: GroceriesPageMessage },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Effect.Services<ReturnType<typeof beautifyGroceries>>>(),
      (context) => () =>
        beautifyGroceries().pipe(
          Effect.catchCause(Effect.logWarning),
          Effect.as(GroceriesPageMessage.CompletedBeautifyGroceries()),
          Effect.provideContext(context),
        ),
    ),
  )
}

// How long an item a typed-in add merged into stays lit
const WaitBeforeUnhighlight = Command.make(
  "WaitBeforeUnhighlight",
  { args: { key: Schema.Finite }, mode: "switch" },
  ({ key }) =>
    Effect.as(
      Effect.sleep(Duration.millis(1200)),
      GroceriesPageMessage.CompletedWaitBeforeUnhighlight({ key }),
    ),
)

const arrayMove = <T>(items: ReadonlyArray<T>, from: number, to: number) => {
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved!)
  return next
}

// The aisles holding the completed items, or the rest
const shownAisles = (
  aisles: ReadonlyArray<GroceryAisleGroup>,
  completed: boolean,
): ReadonlyArray<GroceryAisleGroup> =>
  aisles.flatMap((aisle) => {
    const items = aisle.items.filter((item) => item.completed === completed)
    return items.length === 0 ? [] : [{ name: aisle.name, items }]
  })

const sectionHeadingClass =
  "font-display text-[20px] font-medium tracking-tight"

export const GroceriesPageNoDeps = Html.component({
  name: "GroceriesPage",
  model: Schema.Struct({
    draft: Schema.String,
    suggestionsOpen: Schema.Boolean,
    listPickerOpen: Schema.Boolean,
    listPickerText: Schema.String,
    actionsOpen: Schema.Boolean,
    beautifying: Schema.Boolean,
    merged: Schema.NullOr(
      Schema.Struct({ id: Schema.String, key: Schema.Finite }),
    ),
    mergeCount: Schema.Finite,
  }),
  message: GroceriesPageMessage,
  queries: {
    groceries: { query: GroceryList, args: () => ({}), restore: false },
    suggestions: {
      query: GroceryNameSuggestions,
      args: ({ model }) =>
        model.draft.trim().length < 2 ? undefined : { query: model.draft },
      restore: false,
    },
    aiEnabled: { query: IsAiEnabled, args: () => ({}), restore: false },
  },
  restore: (model) => ({
    ...model,
    suggestionsOpen: false,
    listPickerOpen: false,
    listPickerText: "",
    actionsOpen: false,
    beautifying: false,
    merged: null,
  }),
}).make({
  init: () => ({
    draft: "",
    suggestionsOpen: false,
    listPickerOpen: false,
    listPickerText: "",
    actionsOpen: false,
    beautifying: false,
    merged: null,
    mergeCount: 0,
  }),
  update: {
    UpdatedDraft: ($, { value }) => $.evolve({ draft: value }),
    RequestedOpenSuggestions: ($) => $.evolve({ suggestionsOpen: true }),
    RequestedCloseSuggestions: ($) => $.evolve({ suggestionsOpen: false }),
    PickedSuggestion: ($, { name }) => {
      const groceries = $.queries.groceries
      if (!AsyncResult.isSuccess(groceries)) return $.model
      return $.evolve({ draft: "", suggestionsOpen: false }).run(
        AddGroceryItem.make({ name, list: groceries.value.list }),
      )
    },
    SubmittedAddForm: ($) => {
      const name = $.model.draft.trim()
      const groceries = $.queries.groceries
      if (name === "" || !AsyncResult.isSuccess(groceries)) return $.model
      return $.evolve({ draft: "", suggestionsOpen: false }).run(
        AddGroceryItem.make({ name, list: groceries.value.list }),
      )
    },
    ClickedForgetSuggestion: ($, { name }) =>
      $.run(ForgetGroceryName.make({ name })),
    CompletedAddGroceryItem: ($, { mergedId }) => {
      if (mergedId === null) return $.model
      const key = $.model.mergeCount + 1
      return $.evolve({ merged: { id: mergedId, key }, mergeCount: key }).run(
        WaitBeforeUnhighlight.make({ key }),
      )
    },
    CompletedWaitBeforeUnhighlight: ($, { key }) =>
      $.model.merged?.key === key ? $.evolve({ merged: null }) : $.model,
    RequestedOpenListPicker: ($) => $.evolve({ listPickerOpen: true }),
    RequestedCloseListPicker: ($) =>
      $.evolve({ listPickerOpen: false, listPickerText: "" }),
    RequestedListPickerText: ($, { text }) =>
      $.evolve({ listPickerText: text }),
    PickedList: ($, { value }) => {
      const closed = $.evolve({ listPickerOpen: false, listPickerText: "" })
      return value === null
        ? closed
        : closed.run(SetGroceryCurrentList.make({ list: listOfValue(value) }))
    },
    RequestedOpenActions: ($) => $.evolve({ actionsOpen: true }),
    RequestedCloseActions: ($) => $.evolve({ actionsOpen: false }),
    PickedAction: ($, { action }) => {
      const closed = $.evolve({ actionsOpen: false })
      const groceries = $.queries.groceries
      if (!AsyncResult.isSuccess(groceries)) return closed
      const { aisles, list } = groceries.value
      const items = aisles.flatMap((aisle) => aisle.items)
      const completed = items.filter((item) => item.completed)
      // A clear removes the items this device shows, so an item added on
      // another device at the same time survives it
      switch (action) {
        case "clear-completed":
          return completed.length === 0
            ? closed
            : closed.run(
                ClearGroceryItems.make({
                  ids: completed.map((item) => item.id),
                }),
              )
        case "move-completed":
          return completed.length === 0
            ? closed
            : closed.run(
                MoveGroceryItems.make({
                  items: completed,
                  list: moveCompletedTarget(list),
                }),
              )
        case "clear-all":
          return items.length === 0
            ? closed
            : closed.run(
                ClearGroceryItems.make({ ids: items.map((item) => item.id) }),
              )
      }
    },
    ClickedBeautify: ($) =>
      $.model.beautifying
        ? $.model
        : $.evolve({ beautifying: true }).run(BeautifyGroceries.make({})),
    CompletedBeautifyGroceries: ($) => $.evolve({ beautifying: false }),
    ReorderedAisles: ($, { from, to }) => {
      const groceries = $.queries.groceries
      if (!AsyncResult.isSuccess(groceries)) return $.model
      const { aisles, list } = groceries.value
      // The handles move the aisles shown in the list; the list's order
      // also holds the aisles with only completed items
      const shown = shownAisles(aisles, false)
      const names = aisles.map(({ name }) => name)
      const fromIndex = names.indexOf(shown[from]?.name ?? "")
      const toIndex = names.indexOf(shown[to]?.name ?? "")
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
        return $.model
      }
      return $.run(
        ReorderGroceryAisles.make({
          list,
          aisles: arrayMove(names, fromIndex, toIndex),
        }),
      )
    },
  },
  head: () => [Head.title("Groceries")],
  view: (h, model) => {
    const result = h.queries.groceries
    const groceries = AsyncResult.isSuccess(result) ? result.value : undefined
    const currentList = groceries?.list ?? null
    const total = groceries?.total ?? 0
    const completed = groceries?.completed ?? 0
    const remaining = total - completed
    const done = remaining === 0 && total > 0
    const aiEnabled =
      AsyncResult.isSuccess(h.queries.aiEnabled) && h.queries.aiEnabled.value

    // The list picker: every list, the shown one even before it has items,
    // and a list to create from what's typed
    const typed = model.listPickerText.trim()
    const listNames = groceries?.listNames ?? [null]
    const pickerLists = listNames.includes(currentList)
      ? listNames
      : [...listNames, currentList]
    const listItems = [
      ...(typed !== "" && currentList !== typed && !listNames.includes(typed)
        ? [{ value: createValue(typed), label: `Create "${typed}"` }]
        : []),
      ...pickerLists.map((list) => ({
        value: listValue(list),
        label: list ?? defaultListName,
      })),
    ]
    const filteredListItems = listItems.filter(
      ({ value, label }) =>
        value.startsWith("create:") || listFilter.contains(label, typed),
    )

    const listPicker = Combobox(h, {
      props: {
        open: model.listPickerOpen,
        inputValue: model.listPickerText,
        value: listValue(currentList),
        items: listItems,
        filteredItems: filteredListItems,
        inputInPopup: true,
        autoHighlight: true,
        align: "start",
      },
      onEmit: {
        RequestedOpen: () => GroceriesPageMessage.RequestedOpenListPicker(),
        RequestedClose: () => GroceriesPageMessage.RequestedCloseListPicker(),
        Picked: ({ value }) =>
          GroceriesPageMessage.PickedList({
            value: typeof value === "string" ? value : null,
          }),
        RequestedInputValue: ({ inputValue }) =>
          GroceriesPageMessage.RequestedListPickerText({ text: inputValue }),
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (combobox) =>
        h.div.children(
          combobox
            .trigger(h.button)
            .attr("aria-label", "Grocery lists")
            .class(
              "cursor-pointer text-left outline-none rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50",
            )
            .children(
              h.h1
                .class(
                  "font-display text-[26px] md:text-[32px] md:leading-none font-medium tracking-tight text-left",
                )
                .children(
                  // Blank until the saved list is read, not the default's name
                  groceries === undefined
                    ? "\u00a0"
                    : (currentList ?? defaultListName),
                  // The word joiner keeps the chevron with the last word
                  h.span.class("whitespace-nowrap").children(
                    "\u2060",
                    Icon(h, ChevronDown, {
                      class:
                        "inline-block align-middle ml-1 size-5 text-muted-foreground",
                    }),
                  ),
                ),
            ),
          combobox
            .positioner(h.div)
            .class("z-50 m-0 border-0 bg-transparent p-0 overflow-visible")
            .children(
              combobox
                .popup(h.div)
                .class(
                  "bg-popover text-popover-foreground w-72 min-w-[var(--anchor-width)] rounded-md border shadow-md outline-hidden origin-[var(--transform-origin)] motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  h.div.class("flex items-center border-b px-3").children(
                    Icon(h, Search, {
                      class: "mr-2 h-4 w-4 shrink-0 opacity-50",
                    }),
                    combobox
                      .input(h.input)
                      .attr("placeholder", "Search or create list...")
                      .class(
                        "flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground",
                      ),
                  ),
                  combobox
                    .list(h.div)
                    .class(
                      "max-h-[300px] overflow-y-auto overflow-x-hidden p-1 text-foreground data-[empty]:hidden",
                    )
                    .children(
                      combobox.items.map(({ value, label }) =>
                        combobox
                          .item({ element: h.div, value })
                          .class(
                            "relative flex cursor-default gap-2 select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                          )
                          .children(
                            !value.startsWith("create:") &&
                              Icon(h, Check, {
                                class: cn(
                                  "size-4",
                                  value === listValue(currentList)
                                    ? "opacity-100"
                                    : "opacity-0",
                                ),
                              }),
                            label,
                          ),
                      ),
                    ),
                ),
            ),
        ),
    })

    const actionItems = [
      { value: "clear-completed", label: "Clear completed" },
      {
        value: "move-completed",
        label:
          moveCompletedTarget(currentList) === null
            ? "Move completed to Groceries"
            : "Move completed to Pantry",
        disabled: completed === 0,
      },
      { value: "clear-all", label: "Clear all items" },
    ]
    const actionIcons = {
      "clear-completed": Check,
      "move-completed": SquareArrowRight,
      "clear-all": Trash,
    } as const

    const actionsMenu = Menu(h, {
      props: { open: model.actionsOpen, items: actionItems, align: "end" },
      onEmit: {
        RequestedOpen: () => GroceriesPageMessage.RequestedOpenActions(),
        RequestedClose: () => GroceriesPageMessage.RequestedCloseActions(),
        Picked: ({ value }) =>
          isGroceryAction(value)
            ? GroceriesPageMessage.PickedAction({ action: value })
            : undefined,
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div(
          menu
            .trigger({ element: h.button })
            .attr("aria-label", "List actions")
            .class(buttonClass({ variant: "ghost", size: "sm" }, "p-2"))
            .children(Icon(h, EllipsisVertical, { class: "w-4 h-4" })),
          menu
            .positioner(h.div)
            .class("z-50")
            .children(
              menu
                .popup(h.div)
                .class(
                  "bg-popover text-popover-foreground min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  actionItems.map(({ value, label }) => {
                    const destructive = value === "clear-all"
                    return menu
                      .item({ element: h.div, value })
                      .class(
                        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                        destructive &&
                          "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive dark:data-[highlighted]:bg-destructive/20",
                      )
                      .children(
                        Icon(
                          h,
                          actionIcons[value as keyof typeof actionIcons],
                          {
                            class: cn(
                              "w-4 h-4 mr-2",
                              destructive
                                ? "text-destructive"
                                : "text-muted-foreground",
                            ),
                          },
                        ),
                        label,
                      )
                  }),
                ),
            ),
        ),
    })

    const beautifyButton =
      aiEnabled &&
      h.button
        .attrs({
          type: "button",
          "aria-label": "Tidy the list with AI",
          disabled: model.beautifying ? "" : undefined,
        })
        .class(buttonClass({ variant: "outline", size: "sm" }))
        .on("click", GroceriesPageMessage.ClickedBeautify())
        .children(
          model.beautifying
            ? Icon(h, LoaderCircle, { class: "w-4 h-4 animate-spin" })
            : Icon(h, WandSparkles, { class: "w-4 h-4" }),
        )

    const header = h.header
      .class("bg-background sticky top-bar-offset z-10")
      .children(
        h.div.class("page-wide pt-3 pb-3 md:pt-6").children(
          h.div.class("flex items-center justify-between md:min-h-11").children(
            h.div.class("flex items-center gap-3").children(
              // On desktops the count sits beside the name, as on Recipes
              h.div.class("md:flex md:items-baseline md:gap-4").children(
                listPicker,
                h.p
                  // Re-keyed so the finished line fades in
                  .key(done ? "done" : "counting")
                  .class(
                    "text-sm text-muted-foreground tabular-nums motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300",
                  )
                  .children(
                    done
                      ? "Everything's in the basket"
                      : `${remaining} of ${total} items remaining`,
                  ),
              ),
            ),
            h.div
              .class("flex items-center gap-2")
              .children(beautifyButton, actionsMenu),
          ),
          // Progress bar: as wide as the list column beside the basket
          h.div.class("mt-3 lg:max-w-[calc(50%-1.5rem)]").children(
            h.div.class("w-full bg-muted rounded-full h-1.5").children(
              h.div
                .class(
                  "bg-primary h-1.5 rounded-full motion-safe:transition-[width] motion-safe:duration-500 ease-out-quart",
                )
                .style({
                  width: total > 0 ? `${(completed / total) * 100}%` : "0%",
                }),
            ),
          ),
        ),
      )

    const suggestions = AsyncResult.isSuccess(h.queries.suggestions)
      ? h.queries.suggestions.value
      : []

    const addForm = h.div.class("bg-background").children(
      h.form
        .attr("novalidate", "")
        .on("submit", GroceriesPageMessage.SubmittedAddForm())
        .children(
          h.div.class("py-2").children(
            Autocomplete(h, {
              props: {
                open: model.suggestionsOpen && suggestions.length > 0,
                value: model.draft,
                items: suggestions.map((name) => ({
                  value: name,
                  label: name,
                })),
                filter: "none",
              },
              onEmit: {
                RequestedOpen: () =>
                  GroceriesPageMessage.RequestedOpenSuggestions(),
                RequestedClose: () =>
                  GroceriesPageMessage.RequestedCloseSuggestions(),
                Updated: ({ value, reason }) =>
                  reason === "item-press"
                    ? GroceriesPageMessage.PickedSuggestion({ name: value })
                    : GroceriesPageMessage.UpdatedDraft({ value }),
                Highlighted: () => undefined,
                Settled: () => undefined,
              },
              view: (autocomplete) =>
                h.div.children(
                  autocomplete
                    .input(h.input)
                    .attrs({
                      placeholder: "Add an item...",
                      "aria-label": "Add an item",
                      autocomplete: "off",
                      enterkeyhint: "enter",
                    })
                    .class(inputClass()),
                  autocomplete
                    .positioner(h.div)
                    .class(
                      "z-50 m-0 border-0 bg-transparent p-0 overflow-visible w-[var(--anchor-width)]",
                    )
                    .children(
                      autocomplete
                        .popup(h.div)
                        .class(
                          "mt-1 w-full rounded-xl bg-background border shadow-lg origin-[var(--transform-origin)] motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                        )
                        .children(
                          autocomplete
                            .list(h.div)
                            .class(
                              "max-h-[300px] overflow-y-auto overflow-x-hidden p-1 text-foreground",
                            )
                            .children(
                              autocomplete.items.map(({ value, label }) =>
                                autocomplete
                                  .item({ element: h.div, value })
                                  .class(
                                    "relative flex cursor-default gap-2 select-none items-center justify-between rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                                  )
                                  .children(
                                    h.span.class("truncate").children(label),
                                    h.button
                                      .attrs({
                                        type: "button",
                                        tabindex: "-1",
                                        "aria-label": `Remove ${label} from suggestions`,
                                      })
                                      .class(
                                        buttonClass(
                                          { variant: "ghost" },
                                          "ml-auto h-6 w-6 p-0 text-muted-foreground hover:text-destructive",
                                        ),
                                      )
                                      // The press stays in the input, and
                                      // doesn't pick the suggestion
                                      .on("mousedown", () => undefined, {
                                        preventDefault: "always",
                                      })
                                      .on("mouseup", () => undefined)
                                      .on("click", () =>
                                        GroceriesPageMessage.ClickedForgetSuggestion(
                                          { name: value },
                                        ),
                                      )
                                      .children(Icon(h, X)),
                                  ),
                              ),
                            ),
                        ),
                    ),
                ),
            }),
          ),
        ),
    )

    const rows = (items: ReadonlyArray<GroceryItem>) =>
      h.div.class("divide-y divide-border border-y border-border").children(
        items.map((item) =>
          GroceryRow(h, {
            key: item.idString,
            props: {
              item,
              recipeTitles: (item.recipeIds ?? []).flatMap((id) => {
                const title = groceries?.recipeTitles[uuidString(id)]
                return title === undefined ? [] : [title]
              }),
              highlighted: model.merged?.id === item.idString,
            },
          }),
        ),
      )

    const aisleHeading = (name: string) =>
      h.h2.class(sectionHeadingClass).children(name)

    const emptyState = h.div
      .class(
        "text-center py-16 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:duration-500",
      )
      .children(
        Icon(h, ShoppingCart, {
          class: "w-16 h-16 text-muted-foreground/50 mx-auto mb-4",
        }),
        h.h3
          .class("text-lg font-medium mb-2")
          .children("Your grocery list is empty"),
        h.p
          .class("text-muted-foreground mb-6")
          .children("Add items to start building your shopping list"),
      )

    const listColumn = (aisles: ReadonlyArray<GroceryAisleGroup>) => {
      const shown = shownAisles(aisles, false)
      return SortableList(h, {
        props: { items: shown.map(({ name }) => name) },
        onEmit: ({ from, to }) =>
          GroceriesPageMessage.ReorderedAisles({ from, to }),
        view: (sortableList) => {
          const { announcement } = sortableList
          return h.div(
            // Room at the sides for the drop highlight, which reaches past
            // the aisle
            h.div.class("-mx-3 overflow-hidden px-3").children(
              sortableList
                .list(h.div)
                .class("space-y-4 py-2")
                .children(
                  shown.map(({ name, items }) =>
                    sortableList
                      .item({ element: h.div, id: name })
                      // The highlight reaches past the aisle, so it pads the
                      // content without moving it and takes in the last
                      // item's bottom border
                      .class(
                        "group relative isolate before:absolute before:-inset-x-3 before:-inset-y-2 before:-z-10 before:rounded-xl before:transition-colors data-[drop-position]:before:bg-primary-muted data-[moving]:before:bg-muted",
                      )
                      .children(
                        h.div
                          .class(
                            "flex items-center justify-between mb-1 rounded-lg py-1 group-data-[drop-position]:text-primary",
                          )
                          .children(
                            h.div.class("flex items-center gap-2").children(
                              sortableList
                                .handle({ element: h.button, id: name })
                                .attr("aria-label", `Reorder ${name}`)
                                .class(
                                  "touch-none p-1 -ml-1 rounded text-muted-foreground/60 cursor-grab data-[moving]:cursor-grabbing outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                                )
                                .children(
                                  Icon(h, GripVertical, { class: "size-5" }),
                                ),
                              aisleHeading(name),
                            ),
                          ),
                        rows(items),
                      ),
                  ),
                ),
              total === 0 && emptyState,
            ),
            sortableList
              .status(h.div.class("sr-only"))
              .children(
                announcement === undefined
                  ? ""
                  : announcement._tag === "PickedUp"
                    ? `Picked up ${announcement.id}, position ${announcement.position} of ${announcement.count}. Use the arrow keys to move it, then press the handle again to drop it.`
                    : `${announcement.id}, ${announcement._tag.toLowerCase()}, position ${announcement.position} of ${announcement.count}`,
              ),
          )
        },
      })
    }

    const basketColumn = (aisles: ReadonlyArray<GroceryAisleGroup>) => {
      const shown = shownAisles(aisles, true)
      return (
        shown.length > 0 &&
        h.div.class("-mx-3 overflow-hidden px-3").children(
          h.div.class("space-y-4 py-2").children(
            h.p
              .class(
                "pt-2 font-display text-[20px] font-medium tracking-tight text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300",
              )
              .children("In the basket"),
            shown.map(({ name, items }) =>
              h.div
                .key(name)
                .class("relative isolate")
                .children(
                  h.div
                    .class(
                      "flex items-center justify-between mb-1 rounded-lg py-1",
                    )
                    .children(aisleHeading(name)),
                  rows(items),
                ),
            ),
          ),
        )
      )
    }

    return h.div.class("pb-content").children(
      header,
      groceries === undefined
        ? h.div
            .class("page-wide")
            .children(
              h.div
                .class("p-4 pt-12 space-y-4")
                .children(
                  [0, 1, 2, 3, 4].map((i) =>
                    h.div
                      .key(String(i))
                      .class(
                        "bg-accent animate-pulse rounded-md h-12 w-full mb-4",
                      ),
                  ),
                ),
            )
        : // On wide screens the basket sits in a column beside the list
          h.div
            .class(
              "page-wide lg:grid lg:grid-cols-2 lg:gap-x-12 lg:items-start",
            )
            .children(
              h.div.children(addForm, listColumn(groceries.aisles)),
              h.div.children(basketColumn(groceries.aisles)),
            ),
    )
  },
})

export const GroceriesPage = GroceriesPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GroceryList.layer,
      GroceryNameSuggestions.layer,
      IsAiEnabled.layer,
      AddGroceryItem.layer,
      BeautifyGroceries.layer,
      ClearGroceryItems.layer,
      MoveGroceryItems.layer,
      SetGroceryCurrentList.layer,
      ReorderGroceryAisles.layer,
      ForgetGroceryName.layer,
    ),
  ),
)
