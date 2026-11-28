import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { checkboxClass, inputClass } from "#components/ui/input"
import { GroceryAisle, GroceryItem, GroceryItemId } from "#domain/GroceryItem"
import { Command, Component, UiSchema } from "@effect/ui"
import { Checkbox, Select } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { DateTime, Effect, Layer, Schema } from "effect"
import { Check, ChevronDown, SquarePen, X } from "lucide"
import { writeEvent } from "../../database/services/EventLog.ts"
import { groceryItemCompleted } from "../services/Events.ts"
import { deleteGroceryItems, groceryItemEdit } from "../services/runtime.ts"
import { groceryWriter } from "../services/write.ts"

const vibrate = Effect.sync(() => {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(3)
  }
})
const GroceryItemEdits = Schema.Struct({
  name: Schema.String,
  quantity: Schema.NullOr(Schema.String),
  aisle: Schema.NullOr(GroceryAisle),
})
// Writes

/** Checks an item off, or back on */
export class ToggleGroceryItem extends Command.Service<ToggleGroceryItem>()(
  "groceries/ToggleGroceryItem",
  { args: { item: GroceryItem } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ item }: { readonly item: GroceryItem }) =>
      Effect.andThen(
        writeEvent(groceryItemCompleted(item, !item.completed)),
        vibrate,
      ),
    ),
  )
}
export class RemoveGroceryItem extends Command.Service<RemoveGroceryItem>()(
  "groceries/RemoveGroceryItem",
  { args: { id: GroceryItemId } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ id }: { readonly id: GroceryItemId }) =>
      Effect.andThen(deleteGroceryItems([id]), vibrate),
    ),
  )
}
/** A user's own edit of an item, which teaches its aisle */
export class EditGroceryItem extends Command.Service<EditGroceryItem>()(
  "groceries/EditGroceryItem",
  { args: { previous: GroceryItem, edits: GroceryItemEdits } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        previous,
        edits,
      }: {
        readonly previous: GroceryItem
        readonly edits: typeof GroceryItemEdits.Type
      }) =>
        Effect.flatMap(DateTime.now, (updatedAt) =>
          groceryItemEdit({
            previous,
            item: new GroceryItem({ ...previous, ...edits, updatedAt }),
          }),
        ),
    ),
  )
}
const isGroceryAisle = Schema.is(GroceryAisle)

// "Other" is the placeholder: picking it leaves the item without an aisle
const otherAisle = "Other"

const aisleItems = [
  { value: otherAisle, label: otherAisle },
  ...GroceryAisle.literals.map((value) => ({ value, label: value })),
]

export const GroceryRowMessage = UiSchema.TaggedEnum({
  ToggledCheckbox: {},
  ClickedName: {},
  ClickedEdit: {},
  ClickedRemove: {},
  UpdatedName: { value: Schema.String },
  UpdatedQuantity: { value: Schema.String },
  RequestedOpenAisle: {},
  RequestedCloseAisle: {},
  PickedAisle: { aisle: Schema.NullOr(GroceryAisle) },
  SubmittedEdit: {},
  ClickedCancel: {},
})

/**
 * One item of the grocery list: a checkbox, the name and quantity with the
 * recipes it came from, and buttons to edit it in place or remove it.
 */
export const GroceryRowNoDeps = Html.component({
  name: "GroceryRow",
  props: Schema.Struct({
    item: GroceryItem,
    recipeTitles: Schema.Array(Schema.String),
    /** A typed-in item was just merged into this one */
    highlighted: Schema.Boolean,
  }),
  model: Schema.Struct({
    editing: Schema.Boolean,
    name: Schema.String,
    quantity: Schema.String,
    aisle: Schema.NullOr(GroceryAisle),
    aisleOpen: Schema.Boolean,
    submitted: Schema.Boolean,
  }),
  message: GroceryRowMessage,
  restore: (model) => ({ ...model, aisleOpen: false }),
}).make({
  init: () => ({
    editing: false,
    name: "",
    quantity: "",
    aisle: null,
    aisleOpen: false,
    submitted: false,
  }),
  update: {
    ToggledCheckbox: ($) =>
      $.run(ToggleGroceryItem.make({ item: $.props.item })),
    ClickedName: ($) => $.run(ToggleGroceryItem.make({ item: $.props.item })),
    ClickedRemove: ($) =>
      $.run(RemoveGroceryItem.make({ id: $.props.item.id })),
    ClickedEdit: ($) =>
      $.evolve({
        editing: true,
        name: $.props.item.name,
        quantity: $.props.item.quantity ?? "",
        aisle: $.props.item.aisle,
        aisleOpen: false,
        submitted: false,
      }),
    UpdatedName: ($, { value }) => $.evolve({ name: value }),
    UpdatedQuantity: ($, { value }) => $.evolve({ quantity: value }),
    RequestedOpenAisle: ($) => $.evolve({ aisleOpen: true }),
    RequestedCloseAisle: ($) => $.evolve({ aisleOpen: false }),
    PickedAisle: ($, { aisle }) => $.evolve({ aisle, aisleOpen: false }),
    SubmittedEdit: ($) => {
      const name = $.model.name.trim()
      if (name === "") return $.evolve({ submitted: true })
      const quantity = $.model.quantity.trim()
      return $.evolve({ editing: false, aisleOpen: false }).run(
        EditGroceryItem.make({
          previous: $.props.item,
          edits: {
            name,
            quantity: quantity === "" ? null : quantity,
            aisle: $.model.aisle,
          },
        }),
      )
    },
    ClickedCancel: ($) => $.evolve({ editing: false, aisleOpen: false }),
  },
  view: (h, model) => {
    const { item, recipeTitles, highlighted } = h.props

    const checkbox = Checkbox(h, {
      props: { checked: item.completed },
      onEmit: { Toggled: () => GroceryRowMessage.ToggledCheckbox() },
      view: (checkbox) =>
        checkbox
          .root(h.button)
          .attr("aria-label", item.name)
          .class(checkboxClass("size-[18px] rounded-full"))
          .children(
            item.completed &&
              checkbox
                .indicator(h.span)
                .class(
                  "flex items-center justify-center text-current motion-safe:animate-tick-pop",
                )
                .children(Icon(h, Check, { class: "size-3.5" })),
          ),
    })

    const nameInvalid = model.submitted && model.name.trim() === ""

    const aisleSelect = Select(h, {
      props: {
        open: model.aisleOpen,
        value: model.aisle,
        items: aisleItems,
        placeholder: otherAisle,
        alignItemWithTrigger: false,
      },
      onEmit: {
        RequestedOpen: () => GroceryRowMessage.RequestedOpenAisle(),
        RequestedClose: () => GroceryRowMessage.RequestedCloseAisle(),
        Picked: ({ value }) =>
          GroceryRowMessage.PickedAisle({
            aisle: isGroceryAisle(value) ? value : null,
          }),
        Settled: () => undefined,
      },
      view: (select) =>
        h.div.class("shrink-0").children(
          select
            .trigger(h.button)
            .attrs({ type: "button", tabindex: "-1", "aria-label": "Aisle" })
            .class(
              "border-input data-[placeholder]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none flex h-9 w-fit items-center justify-between gap-2 rounded-md border px-3 py-2 text-base md:text-sm whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:ring-[3px] cursor-pointer",
            )
            .children(
              select.value(h.span).class("line-clamp-1 text-left"),
              select
                .icon(h.span)
                .class("text-muted-foreground")
                .children(Icon(h, ChevronDown, { class: "size-4 opacity-50" })),
            ),
          select
            .positioner(h.div)
            .class("z-50 m-0 border-0 bg-transparent p-0 overflow-visible")
            .children(
              select
                .popup(h.div)
                .class(
                  "bg-popover text-popover-foreground max-h-[min(var(--available-height),24rem)] min-w-[var(--anchor-width)] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md origin-[var(--transform-origin)] motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  aisleItems.map(({ value, label }) =>
                    select
                      .item({ element: h.div, value })
                      .class(
                        "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                      )
                      .children(
                        select.itemText(h.div).children(label),
                        h.span
                          .class(
                            "absolute right-2 flex size-3.5 items-center justify-center",
                          )
                          .children(
                            select
                              .itemIndicator({ element: h.span, value })
                              ?.children(Icon(h, Check, { class: "size-4" })),
                          ),
                      ),
                  ),
                ),
            ),
        ),
    })

    const editForm = h.form
      .class("flex-1")
      .attr("novalidate", "")
      .on("submit", GroceryRowMessage.SubmittedEdit())
      .children(
        h.div.class("p-3").children(
          h.div.class("space-y-2").children(
            h.div.children(
              h.input
                .attrs({
                  placeholder: "Item name",
                  "aria-label": "Item name",
                  "aria-invalid": nameInvalid ? "true" : undefined,
                })
                .value(model.name)
                .on("input", ({ value }) =>
                  GroceryRowMessage.UpdatedName({ value }),
                )
                .class(inputClass()),
              nameInvalid &&
                h.p
                  .class("text-destructive text-sm mt-1")
                  .children("This field is required"),
            ),
            h.div.class("flex gap-2").children(
              h.input
                .attrs({
                  placeholder: "Quantity (optional)",
                  "aria-label": "Quantity",
                  tabindex: "-1",
                })
                .value(model.quantity)
                .on("input", ({ value }) =>
                  GroceryRowMessage.UpdatedQuantity({ value }),
                )
                .class(inputClass("flex-1")),
              aisleSelect,
            ),
            h.div.class("flex gap-2").children(
              h.button
                .attr("type", "submit")
                .class(buttonClass({}, "flex-1 bg-primary hover:bg-primary/90"))
                .children("Save"),
              h.button
                .attr("type", "button")
                .class(buttonClass({ variant: "outline" }, "flex-1"))
                .on("click", GroceryRowMessage.ClickedCancel())
                .children("Cancel"),
            ),
          ),
        ),
      )

    const display = [
      h.div
        .class(
          "flex-1 min-w-0 flex flex-col leading-tight py-1 justify-center",
          item.recipeIds ? "pt-2" : "min-h-12",
          item.completed && "text-muted-foreground",
        )
        .on("click", GroceryRowMessage.ClickedName())
        .children(
          h.div.children(
            // Only the name is struck through, in its own colour; the
            // quantity and recipe keep their usual tone
            h.span
              .class(
                item.completed &&
                  "line-through decoration-1 decoration-current",
              )
              .children(item.name),
            item.quantity &&
              h.span
                .class("text-sm text-muted-foreground ml-2 tabular-nums")
                .children(item.quantity),
          ),
          item.recipeIds &&
            h.div
              .class(
                "text-xs text-muted-foreground [&>*:not(:last-child)]:after:content-['•'] pb-1 [&>*:not(:last-child)]:after:mx-1",
              )
              .children(
                recipeTitles.map((title, i) =>
                  h.span.key(String(i)).children(title),
                ),
              ),
        ),
      h.div.children(
        h.button
          .attrs({ type: "button", "aria-label": `Edit ${item.name}` })
          .class(
            buttonClass(
              { variant: "ghost", size: "sm" },
              "p-2! text-muted-foreground/60 hover:text-primary shrink-0 -mr-2",
            ),
          )
          .on("click", GroceryRowMessage.ClickedEdit())
          .children(Icon(h, SquarePen)),
        h.button
          .attrs({ type: "button", "aria-label": `Remove ${item.name}` })
          .class(
            buttonClass(
              { variant: "ghost", size: "sm" },
              "p-2! text-muted-foreground/60 hover:text-destructive shrink-0",
            ),
          )
          .on("click", GroceryRowMessage.ClickedRemove())
          .children(Icon(h, X)),
      ),
    ]

    // A checked item moves to the basket, so it slides into its new place.
    // A typed-in item merged into this one lights it up for a moment, past
    // the row's edges like the aisle drop highlight.
    return h.div
      .class(
        "relative isolate flex items-center gap-3 transition-colors",
        !item.completed && "active:bg-muted",
        "before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg before:transition-colors before:duration-700",
        highlighted && "before:bg-primary-muted",
        !model.editing && "cursor-default",
        "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-2 motion-safe:duration-300",
      )
      .children(checkbox, ...(model.editing ? [editForm] : display))
  },
})

export const GroceryRow = GroceryRowNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ToggleGroceryItem.layer,
      RemoveGroceryItem.layer,
      EditGroceryItem.layer,
    ),
  ),
)
