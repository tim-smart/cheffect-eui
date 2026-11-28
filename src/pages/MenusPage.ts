/**
 * The saved menus as tiles: each menu's days as a grid of plates, then its
 * name and size. A tile's menu adds it to the meal plan, renames it in place,
 * or removes it.
 */
import { writeEvent } from "@/EventLog"
import { MenuEvent, menuUpdate } from "@/Menus/Events"
import { MenuRepo } from "@/Menus/Repo"
import { Menu, MenuId } from "@/domain/Menu"
import { Recipe } from "@/domain/Recipe"
import { navigate } from "@/lib/navigation"
import type { MenuListValue } from "@/queries/menus/MenuList"
import { MenuList } from "@/queries/menus/MenuList"
import { AppRoute } from "@/routes"
import { Command } from "@effect/ui"
import { DateTime, Effect, Schema } from "effect"

import {
  MealPlanDatePicker,
  MealPlanDatePickerTarget,
} from "@/MealPlan/DatePicker"
import { Icon } from "@/components/Icon"
import { buttonClass } from "@/components/ui/button"
import { inputClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { menuHref } from "@/routes"
import { Component, Head, UiSchema, type View } from "@effect/ui"
import { Menu as DropdownMenu } from "@effect/ui-kit"
import { Html, HtmlCommand } from "@effect/ui/html"
import { Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Calendar, ChefHat, Edit, MoreVertical, Plus, Trash } from "lucide"

// Writes
//
// A write that fails is logged, as the reference app did, and the menu shows
// what was written.

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>
const writer = <Args, R extends WriteServices | MenuRepo>(
  body: (args: Args) => Effect.Effect<void, unknown, R>,
) =>
  Effect.map(
    Effect.context<R>(),
    (context) => (args: Args) =>
      body(args).pipe(
        Effect.catchCause(Effect.logWarning),
        Effect.provideContext(context),
      ),
  )
const confirm = (message: string) =>
  Effect.sync(() => typeof window !== "undefined" && window.confirm(message))
/**
 * Asks, then removes a menu. From the menu's own page, `leave` goes back to
 * the list first.
 */
export class CreateMenu extends Command.Service<CreateMenu>()(
  "menus/CreateMenu",
  { args: { name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(({ name }: { readonly name: string }) =>
      writeEvent(MenuEvent.set(Menu.fromForm({ name: name.trim() }))),
    ),
  )
}
export class RenameMenu extends Command.Service<RenameMenu>()(
  "menus/RenameMenu",
  { args: { menu: Menu, name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(({ menu, name }: { readonly menu: Menu; readonly name: string }) =>
      Effect.gen(function* () {
        const trimmed = name.trim()
        if (trimmed === "" || trimmed === menu.name) return
        yield* writeEvent(
          menuUpdate({
            ...menu,
            name: trimmed,
            updatedAt: yield* DateTime.now,
          }),
        )
      }),
    ),
  )
}

export class RemoveMenu extends Command.Service<RemoveMenu>()(
  "menus/RemoveMenu",
  { args: { id: MenuId, leave: Schema.Boolean } },
) {
  static readonly layer = this.toLayer(
    writer(({ id, leave }: { readonly id: MenuId; readonly leave: boolean }) =>
      Effect.gen(function* () {
        if (!(yield* confirm("Are you sure you want to remove this menu?"))) {
          return
        }
        // Written before leaving, as leaving the page stops its Commands
        yield* writeEvent(MenuEvent.remove({ id }))
        if (leave) navigate(AppRoute.print(AppRoute.Menus()))
      }),
    ),
  )
}

export const MenusPageMessage = UiSchema.TaggedEnum({
  ClickedNew: {},
  UpdatedNewName: { value: Schema.String },
  SubmittedNew: {},
  ClickedCancelNew: {},
  RequestedOpenTileMenu: { triggerId: Schema.NullOr(Schema.String) },
  RequestedCloseTileMenu: {},
  PickedTileAction: { value: Schema.String },
  UpdatedRename: { value: Schema.String },
  SubmittedRename: {},
  CancelledRename: {},
  PickedDay: {},
  RequestedCloseDatePicker: {},
})

type Msg = typeof MenusPageMessage.Type
type TileTrigger = (menu: Menu) => View.Content<Msg>

const NewNameField = Html.ref("MenusPage.newName", "input")
const RenameField = Html.ref("MenusPage.rename", "input")

const silent = () => Component.noop

const tileTriggerId = (menu: Menu) => `menu-actions-${menu.idString}`

const tileMenuItems = [
  { value: "plan", label: "Add to meal plan" },
  { value: "rename", label: "Rename" },
  { value: "remove", label: "Remove" },
]

const menuPopupClass =
  "min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95"

const menuItemClass = (destructive = false) =>
  cn(
    "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0",
    destructive
      ? "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive dark:data-[highlighted]:bg-destructive/20"
      : "[&_svg]:text-muted-foreground",
  )

// The most days a tile draws; the day count beside the name stays exact
const gridDays = 35

const Editing = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  submitted: Schema.Boolean,
})

export const MenusPageNoDeps = Html.component({
  name: "MenusPage",
  model: Schema.Struct({
    adding: Schema.Boolean,
    newName: Schema.String,
    /** Set once the new menu was submitted, so an empty name shows as wrong
     * only then */
    newSubmitted: Schema.Boolean,
    tileMenu: Schema.Struct({
      open: Schema.Boolean,
      triggerId: Schema.NullOr(Schema.String),
    }),
    /** The menu being renamed in place */
    editing: Schema.NullOr(Editing),
    /** The menu being added to the plan; kept while the calendar closes */
    datePicker: Schema.NullOr(
      Schema.Struct({ menuId: Schema.String, anchor: Schema.String }),
    ),
    datePickerOpen: Schema.Boolean,
  }),
  message: MenusPageMessage,
  queries: {
    menus: { query: MenuList, args: () => ({}), restore: false },
  },
  restore: (model) => ({
    ...model,
    tileMenu: { open: false, triggerId: null },
    editing: null,
    datePickerOpen: false,
  }),
}).make({
  init: () => ({
    adding: false,
    newName: "",
    newSubmitted: false,
    tileMenu: { open: false, triggerId: null },
    editing: null,
    datePicker: null,
    datePickerOpen: false,
  }),
  update: ($, message) => {
    const list = AsyncResult.isSuccess($.queries.menus)
      ? $.queries.menus.value
      : undefined
    const menuFor = (id: string | null) =>
      list?.menus.find((menu) => menu.idString === id)
    const tileMenuClosed = { open: false, triggerId: null }

    return MenusPageMessage.match(message, {
      ClickedNew: () =>
        $.evolve({ adding: true }).run(HtmlCommand.focus(NewNameField, silent)),
      UpdatedNewName: ({ value }) => $.evolve({ newName: value }),
      SubmittedNew: () =>
        $.model.newName.trim() === ""
          ? $.evolve({ newSubmitted: true })
          : $.evolve({ adding: false, newName: "", newSubmitted: false }).run(
              CreateMenu.make({ name: $.model.newName }),
            ),
      ClickedCancelNew: () =>
        $.evolve({ adding: false, newName: "", newSubmitted: false }),
      RequestedOpenTileMenu: ({ triggerId }) =>
        $.evolve({ tileMenu: { open: true, triggerId } }),
      RequestedCloseTileMenu: () => $.evolve({ tileMenu: tileMenuClosed }),
      PickedTileAction: ({ value }) => {
        const triggerId = $.model.tileMenu.triggerId
        const menu = menuFor(
          triggerId === null ? null : triggerId.replace("menu-actions-", ""),
        )
        const closed = $.evolve({ tileMenu: tileMenuClosed })
        if (menu === undefined || triggerId === null) return closed
        switch (value) {
          case "plan":
            return closed.evolve({
              datePicker: { menuId: menu.idString, anchor: triggerId },
              datePickerOpen: true,
            })
          case "rename":
            return closed
              .evolve({
                editing: {
                  id: menu.idString,
                  name: menu.name,
                  submitted: false,
                },
              })
              .run(HtmlCommand.focus(RenameField, silent))
          default:
            return closed.run(RemoveMenu.make({ id: menu.id, leave: false }))
        }
      },
      UpdatedRename: ({ value }) =>
        $.model.editing === null
          ? $.model
          : $.evolve({ editing: { ...$.model.editing, name: value } }),
      SubmittedRename: () => {
        const editing = $.model.editing
        const menu = menuFor(editing?.id ?? null)
        if (editing === null || menu === undefined) {
          return $.evolve({ editing: null })
        }
        if (editing.name.trim() === "") {
          return $.evolve({ editing: { ...editing, submitted: true } })
        }
        return $.evolve({ editing: null }).run(
          RenameMenu.make({ menu, name: editing.name }),
        )
      },
      CancelledRename: () => $.evolve({ editing: null }),
      PickedDay: () => $.evolve({ datePickerOpen: false }),
      RequestedCloseDatePicker: () => $.evolve({ datePickerOpen: false }),
    })
  },
  head: () => [Head.title("Menus")],
  view: (h, model) => {
    const result = h.queries.menus
    const list = AsyncResult.isSuccess(result) ? result.value : undefined

    const addMenuButton = (small: boolean) =>
      h.button
        .attr("type", "button")
        .class(
          small
            ? buttonClass(
                { variant: "outline", size: "sm" },
                "h-10 rounded-full px-4 shadow-none",
              )
            : buttonClass(
                {},
                "bg-primary hover:bg-primary/90 h-12 px-6 rounded-full shadow-none",
              ),
        )
        .on("click", MenusPageMessage.ClickedNew())
        .children(Icon(h, Plus), small ? "New" : "Add Menu")

    const addMenuForm = model.adding
      ? h.form
          .class("md:max-w-md bg-card rounded-xl p-3")
          .on("submit", MenusPageMessage.SubmittedNew())
          .children(
            h.h3.class("font-medium mb-2").children("Add new menu"),
            h.div.class("space-y-2").children(
              h.input
                .ref(NewNameField)
                .attrs({
                  type: "text",
                  name: "name",
                  placeholder: "Menu name",
                  "aria-label": "Menu name",
                  "aria-invalid":
                    model.newSubmitted && model.newName.trim() === ""
                      ? "true"
                      : undefined,
                })
                .class(inputClass())
                .value(model.newName)
                .on("input", ({ value }) =>
                  MenusPageMessage.UpdatedNewName({ value }),
                ),
              h.div.class("flex gap-2").children(
                h.button
                  .attr("type", "submit")
                  .class(
                    buttonClass({}, "flex-1 bg-primary hover:bg-primary/90"),
                  )
                  .children("Add menu"),
                h.button
                  .attr("type", "button")
                  .class(buttonClass({ variant: "outline" }, "flex-1"))
                  .on("click", MenusPageMessage.ClickedCancelNew())
                  .children("Cancel"),
              ),
            ),
          )
      : null

    // A day with a recipe: its initial on the brand tint, under its photo
    // when it has one, so a photo that fails to load leaves the initial
    const dayPlate = (recipe: Recipe, index: number) => {
      const initial = Array.from(recipe.title.trim())[0]?.toLocaleUpperCase()
      return h.div
        .key(`${index}:${recipe.idString}`)
        .attr("title", recipe.title)
        .class(
          "@container relative aspect-square overflow-hidden rounded-[5px] bg-primary-muted text-primary",
        )
        .children(
          initial
            ? h.span
                .class(
                  "absolute inset-0 flex items-center justify-center font-display text-[48cqw] font-medium leading-none tracking-tight select-none",
                )
                .children(initial)
            : h.div
                .class("absolute inset-0 flex items-center justify-center")
                .children(Icon(h, ChefHat, { class: "size-[42%] opacity-60" })),
          recipe.imageUrl
            ? h.div
                .attr(
                  "style",
                  `background-image: url(${JSON.stringify(recipe.imageUrl)})`,
                )
                .class(
                  "absolute inset-0 bg-cover bg-center motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500",
                )
            : null,
        )
    }

    // A menu's days as plates, a week to a row, so a week and a fortnight
    // look like what they are. An unplanned day is hatched; until the
    // entries load every day is plain.
    const dayGrid = (
      days: number,
      recipes: ReadonlyArray<Recipe | null> | undefined,
    ) => {
      const count = Math.min(gridDays, Math.max(1, Math.floor(days)))
      return h.div
        .attr("aria-hidden", "true")
        .class(
          "grid grid-cols-7 gap-0.5 overflow-hidden rounded-xl motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:group-active:scale-[0.97]",
        )
        .children(
          Array.from({ length: count }, (_, index) => {
            const recipe = recipes?.[index]
            if (recipes === undefined) {
              return h.div
                .key(`${index}`)
                .class("aspect-square rounded-[5px] bg-muted")
            }
            if (recipe === undefined || recipe === null) {
              return h.div
                .key(`${index}`)
                .class(
                  "aspect-square rounded-[5px] bg-muted/50 bg-[repeating-linear-gradient(135deg,var(--border)_0_1px,transparent_1px_6px)]",
                )
            }
            return dayPlate(recipe, index)
          }),
        )
    }

    const renameForm = (editing: typeof Editing.Type) =>
      h.form.on("submit", MenusPageMessage.SubmittedRename()).children(
        h.input
          .ref(RenameField)
          .attrs({
            type: "text",
            name: "name",
            placeholder: "Menu name",
            "aria-label": "Menu name",
            "aria-invalid":
              editing.submitted && editing.name.trim() === ""
                ? "true"
                : undefined,
          })
          .class(inputClass())
          .value(editing.name)
          .on("input", ({ value }) => MenusPageMessage.UpdatedRename({ value }))
          .on("keydown", ({ key }) =>
            key === "Escape" ? MenusPageMessage.CancelledRename() : undefined,
          ),
      )

    const tile = (
      menu: Menu,
      index: number,
      list: MenuListValue,
      trigger: TileTrigger,
    ) => {
      const editing =
        model.editing !== null && model.editing.id === menu.idString
          ? model.editing
          : null
      const recipeCount = list.recipeCounts[menu.idString] ?? 0
      const body = [
        dayGrid(menu.days, list.dayPreviews[menu.idString]),
        h.div
          .class("mt-2 md:mt-3 pr-10")
          .children(
            editing !== null
              ? renameForm(editing)
              : h.h3
                  .class(
                    "font-display text-[18px] md:text-[20px] font-medium leading-6 tracking-tight line-clamp-1",
                  )
                  .children(menu.name),
            h.p
              .class(
                "mt-0.5 flex h-[18px] items-center gap-1 text-[13px] leading-[18px] text-muted-foreground tabular-nums",
              )
              .children(
                h.span.children(`${menu.days} days`),
                h.span.children("·"),
                h.span.children(`${recipeCount} recipes`),
              ),
          ),
      ]
      return h.div
        .key(menu.idString)
        .class("motion-safe:animate-rise-in stagger")
        .attr("style", `--i: ${index}`)
        .children(
          h.div.class("group relative").children(
            // While renaming, the tile isn't a link, so typing and clicking
            // in the field stay on this page
            editing !== null
              ? h.div.class("block rounded-xl").children(...body)
              : h.a
                  .attr("href", menuHref(menu.idString))
                  .class(
                    "block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  )
                  .children(...body),
            trigger(menu),
          ),
        )
    }

    // One menu for every tile, opened against the trigger that was pressed
    const menuList = (list: MenuListValue) =>
      list.menus.length === 0
        ? h.div
            .class(
              "text-center py-16 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:duration-500",
            )
            .children(
              Icon(h, ChefHat, {
                class: "w-16 h-16 text-muted-foreground/50 mx-auto mb-4",
              }),
              h.h3.class("text-lg font-medium mb-2").children("No menus yet"),
              h.p
                .class(
                  "text-muted-foreground mb-6 px-4 max-w-sm mx-auto text-balance",
                )
                .children(
                  "Plan a week or a fortnight of recipes once, then add it to the meal plan whenever you like.",
                ),
              addMenuButton(false),
            )
        : DropdownMenu(h, {
            key: "tile",
            props: {
              open: model.tileMenu.open,
              triggerId: model.tileMenu.triggerId,
              items: tileMenuItems,
              align: "end",
              // Renaming focuses the name field instead of the trigger
              finalFocus: model.editing === null,
            },
            onEmit: {
              RequestedOpen: ({ triggerId }) =>
                MenusPageMessage.RequestedOpenTileMenu({ triggerId }),
              RequestedClose: () => MenusPageMessage.RequestedCloseTileMenu(),
              Picked: ({ value }) =>
                MenusPageMessage.PickedTileAction({ value }),
              Highlighted: () => undefined,
              RequestedQuery: () => undefined,
              Settled: () => undefined,
            },
            view: (dropdown) => {
              const trigger = (menu: Menu) =>
                dropdown
                  .trigger({
                    element: h.button.attr("id", tileTriggerId(menu)),
                  })
                  .attr("aria-label", `Actions for ${menu.name}`)
                  .class(
                    buttonClass(
                      { variant: "ghost", size: "sm" },
                      "absolute -right-1.5 bottom-0.5 size-9 rounded-full p-0 text-muted-foreground hover:text-foreground",
                    ),
                  )
                  .children(Icon(h, MoreVertical, { class: "w-4 h-4" }))
              const popup = dropdown
                .positioner(h.div)
                .class("z-50")
                .children(
                  dropdown
                    .popup(h.div)
                    .class(menuPopupClass)
                    .children(
                      dropdown
                        .item({ element: h.div, value: "plan" })
                        .class(menuItemClass())
                        .children(Icon(h, Calendar), "Add to meal plan"),
                      dropdown
                        .item({ element: h.div, value: "rename" })
                        .class(menuItemClass())
                        .children(Icon(h, Edit), "Rename"),
                      dropdown
                        .item({ element: h.div, value: "remove" })
                        .class(menuItemClass(true))
                        .children(Icon(h, Trash), "Remove"),
                    ),
                )
              // Tiles start at the top of their row: a fortnight is taller
              // than a week
              return h.div.children(
                h.div
                  .class(
                    "grid items-start gap-x-3 gap-y-5 md:grid-cols-2 md:gap-x-5 md:gap-y-6 lg:grid-cols-3",
                  )
                  .children(
                    list.menus.map((menu, index) =>
                      tile(menu, index, list, trigger),
                    ),
                  ),
                popup,
              )
            },
          })

    return h.div.class("pb-content").children(
      h.header.class("bg-background sticky top-bar-offset z-10").children(
        h.div.class("page-wide pt-3 pb-3 md:pt-6").children(
          h.div.class("flex items-center justify-between md:min-h-11").children(
            // The count sits on the heading's baseline, as it does on the
            // recipes page
            h.div
              .class("flex items-baseline")
              .children(
                h.h1
                  .class(
                    "font-display text-[26px] md:text-[32px] md:leading-none font-medium tracking-tight",
                  )
                  .children("Menus"),
                list === undefined
                  ? null
                  : h.span
                      .class("ml-4 text-sm text-muted-foreground tabular-nums")
                      .children(`${list.menus.length} saved`),
              ),
            h.div.class("flex-1"),
            h.div.children(addMenuButton(true)),
          ),
        ),
      ),
      h.main
        .class("page-wide py-2 flex flex-col gap-4")
        .children(
          addMenuForm,
          AsyncResult.isFailure(result)
            ? h.p
                .attr("role", "alert")
                .class("text-center py-16 text-muted-foreground")
                .children("Couldn't load menus. Reload the app to try again.")
            : list === undefined
              ? null
              : menuList(list),
        ),
      model.datePicker === null
        ? null
        : MealPlanDatePicker(h, {
            props: {
              target: MealPlanDatePickerTarget.Menu({
                id: model.datePicker.menuId,
              }),
              open: model.datePickerOpen,
              anchor: model.datePicker.anchor,
              align: "end",
            },
            onEmit: {
              Picked: () => MenusPageMessage.PickedDay(),
              RequestedClose: () => MenusPageMessage.RequestedCloseDatePicker(),
            },
          }),
    )
  },
})

export const MenusPage = MenusPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      MenuList.layer,
      CreateMenu.layer,
      RenameMenu.layer,
      RemoveMenu.layer,
    ),
  ),
)
