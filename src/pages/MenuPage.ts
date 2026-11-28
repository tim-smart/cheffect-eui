/**
 * A menu's days, each with its meals and note. Meals are dragged between
 * days by their grip, a day adds a meal from the recipe drawer, and the
 * header adds the whole menu to the meal plan.
 */
import { writeEvent } from "@/EventLog"
import {
  MenuDayNoteEvent,
  MenuEntryEvent,
  MenuEvent,
  menuDayNoteUpdate,
  menuEntryDay,
} from "@/Menus/Events"
import { MenuRepo } from "@/Menus/Repo"
import { setMenuDays } from "@/Menus/menus"
import { Menu, MenuId } from "@/domain/Menu"
import { MenuDayNote } from "@/domain/MenuDayNote"
import { MenuEntry, MenuEntryId } from "@/domain/MenuEntry"
import { Recipe, RecipeId } from "@/domain/Recipe"
import { uuidString } from "@/lib/Id"
import { navigate } from "@/lib/navigation"
import type { MenuDetailValue } from "@/queries/menus/MenuById"
import { MenuById } from "@/queries/menus/MenuById"
import { AppRoute } from "@/routes"
import { Command } from "@effect/ui"
import { DateTime, Effect, Option, Schema } from "effect"

import {
  MealPlanDatePicker,
  MealPlanDatePickerTarget,
} from "@/MealPlan/DatePicker"
import { SelectRecipeDrawer } from "@/Recipes/Drawer"
import { RecipeThumbnail, recipeSummary } from "@/Recipes/List"
import { DayNote, dayNoteFieldClass } from "@/components/DayNote"
import { Icon } from "@/components/Icon"
import { buttonClass } from "@/components/ui/button"
import { inputClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { recipeHref } from "@/routes"
import { Component, Head, Router, UiSchema } from "@effect/ui"
import { Menu as DropdownMenu } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowLeft,
  Calendar,
  GripVertical,
  MessageSquare,
  MessageSquarePlus,
  MoreVertical,
  Plus,
  Trash,
  X,
} from "lucide"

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
/** Changes how many days a menu has; fewer drops the days past the end */
export class SetMenuDays extends Command.Service<SetMenuDays>()(
  "menus/SetMenuDays",
  { args: { menu: Menu, days: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(({ menu, days }: { readonly menu: Menu; readonly days: number }) =>
      setMenuDays(menu, days),
    ),
  )
}
export class AddMenuEntry extends Command.Service<AddMenuEntry>()(
  "menus/AddMenuEntry",
  { args: { menuId: MenuId, recipeId: RecipeId, day: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(
      (entry: {
        readonly menuId: MenuId
        readonly recipeId: RecipeId
        readonly day: number
      }) => writeEvent(MenuEntryEvent.set(MenuEntry.fromForm(entry))),
    ),
  )
}
export class RemoveMenuEntry extends Command.Service<RemoveMenuEntry>()(
  "menus/RemoveMenuEntry",
  { args: { id: MenuEntryId, menuId: MenuId } },
) {
  static readonly layer = this.toLayer(
    writer((key: { readonly id: MenuEntryId; readonly menuId: MenuId }) =>
      writeEvent(MenuEntryEvent.remove(key)),
    ),
  )
}
/** Moves an entry to another day of its menu */
export class MoveMenuEntry extends Command.Service<MoveMenuEntry>()(
  "menus/MoveMenuEntry",
  { args: { id: MenuEntryId, menuId: MenuId, day: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({
        id,
        menuId,
        day,
      }: {
        readonly id: MenuEntryId
        readonly menuId: MenuId
        readonly day: number
      }) =>
        Effect.gen(function* () {
          yield* writeEvent(
            menuEntryDay({ id, menuId }, day, yield* DateTime.now),
          )
          if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            navigator.vibrate(3)
          }
        }),
    ),
  )
}
/**
 * Writes a menu day's note as typed: an empty one removes the day's note,
 * and one that hasn't changed writes nothing
 */
export class SaveMenuDayNote extends Command.Service<SaveMenuDayNote>()(
  "menus/SaveMenuDayNote",
  { args: { menuId: MenuId, day: Schema.Finite, note: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({
        menuId,
        day,
        note,
      }: {
        readonly menuId: MenuId
        readonly day: number
        readonly note: string
      }) =>
        Effect.gen(function* () {
          const trimmed = note.trim()
          const detail = yield* MenuRepo.use((repo) =>
            repo.byId(uuidString(menuId)),
          )
          const existing = Option.flatMapNullishOr(detail, ({ notes }) =>
            notes.find((note) => note.day === day),
          ).pipe(Option.getOrUndefined)
          if (trimmed.length === 0) {
            if (existing) {
              yield* writeEvent(
                MenuDayNoteEvent.remove({ id: existing.id, menuId }),
              )
            }
            return
          }
          if (existing) {
            if (existing.note === trimmed) return
            yield* writeEvent(
              menuDayNoteUpdate(menuId, {
                ...existing,
                note: trimmed,
                updatedAt: yield* DateTime.now,
              }),
            )
            return
          }
          yield* writeEvent(
            MenuDayNoteEvent.set(
              MenuDayNote.fromForm({ menuId, day, note: trimmed }),
            ),
          )
        }),
    ),
  )
}

export const MenuPageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  ClickedPlan: {},
  PickedDay: {},
  RequestedCloseDatePicker: {},
  RequestedOpenOptions: {},
  RequestedCloseOptions: {},
  PickedOption: { value: Schema.String },
  ClickedAddMeal: { day: Schema.Finite },
  SelectedRecipe: { recipe: Recipe },
  RequestedClosePicker: {},
  ClickedRemoveMeal: { id: Schema.String },
  DraggedOver: { day: Schema.Finite },
  DraggedOut: { day: Schema.Finite },
  Dropped: { day: Schema.Finite, id: Schema.String },
  SavedNote: { day: Schema.Finite, note: Schema.String },
  UpdatedDays: { value: Schema.String },
  CommittedDays: {},
})

/** What a dragged meal carries: its entry's id string */
const EntryType = "application/x-cheffect-menu-entry"

const planButtonId = "menu-plan"

const optionItems = [{ value: "remove", label: "Remove" }]

const menuPopupClass =
  "min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95"

const destructiveItemClass =
  "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none [&_svg]:size-4 [&_svg]:shrink-0 text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive dark:data-[highlighted]:bg-destructive/20"

const iconButtonClass = "h-8 w-8 p-0 text-muted-foreground"

const currentDetail = (
  result: AsyncResult.AsyncResult<MenuDetailValue | null, unknown>,
) => (AsyncResult.isSuccess(result) ? result.value : null)

export const MenuPageNoDeps = Html.component({
  name: "MenuPage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({
    datePickerOpen: Schema.Boolean,
    optionsOpen: Schema.Boolean,
    /** The day the recipe drawer adds to; kept while it closes */
    pickerDay: Schema.NullOr(Schema.Finite),
    pickerOpen: Schema.Boolean,
    /** The day a dragged meal would land on */
    over: Schema.NullOr(Schema.Finite),
    /** The day count as typed, over the count it was typed over. Once the
     * menu's count changes the field shows that instead. */
    days: Schema.NullOr(
      Schema.Struct({ value: Schema.String, over: Schema.Finite }),
    ),
  }),
  message: MenuPageMessage,
  queries: {
    menu: {
      query: MenuById,
      args: ({ props }) => ({ id: props.id }),
      restore: false,
    },
  },
  restore: (model) => ({
    ...model,
    datePickerOpen: false,
    optionsOpen: false,
    pickerOpen: false,
    over: null,
  }),
}).make({
  init: () => ({
    datePickerOpen: false,
    optionsOpen: false,
    pickerDay: null,
    pickerOpen: false,
    over: null,
    days: null,
  }),
  update: ($, message) => {
    const detail = currentDetail($.queries.menu)
    const entryFor = (id: string) =>
      detail?.entries.find((entry) => entry.idString === id)

    return MenuPageMessage.match(message, {
      ClickedBack: () => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      ClickedPlan: () => $.evolve({ datePickerOpen: true }),
      PickedDay: () => $.evolve({ datePickerOpen: false }),
      RequestedCloseDatePicker: () => $.evolve({ datePickerOpen: false }),
      RequestedOpenOptions: () => $.evolve({ optionsOpen: true }),
      RequestedCloseOptions: () => $.evolve({ optionsOpen: false }),
      PickedOption: () => {
        const closed = $.evolve({ optionsOpen: false })
        return detail === null
          ? closed
          : closed.run(RemoveMenu.make({ id: detail.menu.id, leave: true }))
      },
      ClickedAddMeal: ({ day }) =>
        $.evolve({ pickerDay: day, pickerOpen: true }),
      SelectedRecipe: ({ recipe }) => {
        const day = $.model.pickerDay
        const closed = $.evolve({ pickerOpen: false })
        return day === null || detail === null
          ? closed
          : closed.run(
              AddMenuEntry.make({
                menuId: detail.menu.id,
                recipeId: recipe.id,
                day,
              }),
            )
      },
      RequestedClosePicker: () => $.evolve({ pickerOpen: false }),
      ClickedRemoveMeal: ({ id }) => {
        const entry = entryFor(id)
        return entry === undefined || detail === null
          ? $.model
          : $.run(
              RemoveMenuEntry.make({ id: entry.id, menuId: detail.menu.id }),
            )
      },
      DraggedOver: ({ day }) => $.evolve({ over: day }),
      DraggedOut: ({ day }) =>
        $.model.over === day ? $.evolve({ over: null }) : $.model,
      Dropped: ({ day, id }) => {
        const entry = entryFor(id)
        const settled = $.evolve({ over: null })
        return entry === undefined || detail === null || entry.day === day
          ? settled
          : settled.run(
              MoveMenuEntry.make({ id: entry.id, menuId: detail.menu.id, day }),
            )
      },
      SavedNote: ({ day, note }) =>
        detail === null
          ? $.model
          : $.run(SaveMenuDayNote.make({ menuId: detail.menu.id, day, note })),
      UpdatedDays: ({ value }) =>
        detail === null
          ? $.model
          : $.evolve({ days: { value, over: detail.menu.days } }),
      // A count that isn't a whole number of at least one is ignored
      CommittedDays: () => {
        const days = $.model.days
        return detail === null ||
          days === null ||
          days.over !== detail.menu.days
          ? $.model
          : $.run(
              SetMenuDays.make({ menu: detail.menu, days: Number(days.value) }),
            )
      },
    })
  },
  head: () => [Head.title("Menu")],
  view: (h, model) => {
    const result = h.queries.menu

    const notFound = () =>
      h.div
        .class("p-4 text-center text-muted-foreground")
        .children(
          h.h2.class("text-xl font-semibold mb-2").children("Menu Not Found"),
          h.p
            .class("text-sm")
            .children(
              "The menu you are looking for does not exist or has been removed.",
            ),
        )

    const options = DropdownMenu(h, {
      props: { open: model.optionsOpen, items: optionItems, align: "end" },
      onEmit: {
        RequestedOpen: () => MenuPageMessage.RequestedOpenOptions(),
        RequestedClose: () => MenuPageMessage.RequestedCloseOptions(),
        Picked: ({ value }) => MenuPageMessage.PickedOption({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div(
          menu
            .trigger({ element: h.button })
            .attr("aria-label", "Menu options")
            .class(buttonClass({ variant: "ghost", size: "sm" }, "p-2"))
            .children(Icon(h, MoreVertical, { class: "w-4 h-4" })),
          menu
            .positioner(h.div)
            .class("z-50")
            .children(
              menu
                .popup(h.div)
                .class(menuPopupClass)
                .children(
                  menu
                    .item({ element: h.div, value: "remove" })
                    .class(destructiveItemClass)
                    .children(Icon(h, Trash), "Remove"),
                ),
            ),
        ),
    })

    const meal = (entry: MenuEntry) => {
      const { recipe } = entry
      return h.a
        .key(entry.idString)
        .attr("href", recipeHref(recipe.idString))
        .draggable({ [EntryType]: entry.idString }, { effectAllowed: "move" })
        .class(
          "flex items-center p-1.5 pr-1 gap-3 bg-card relative rounded-xl transition-colors active:bg-muted md:w-80 md:hover:bg-muted",
        )
        .children(
          h.div.class("flex items-stretch -ml-3").children(
            h.div
              .class("touch-none p-2 flex items-center cursor-grab")
              .children(
                Icon(h, GripVertical, {
                  class: "size-5 text-muted-foreground/50",
                }),
              ),
            RecipeThumbnail(h, recipe, "w-12 h-12 -ml-0.5 rounded-lg bg-muted"),
          ),
          h.div
            .class("flex-1 min-w-0")
            .children(
              h.h4
                .class(
                  "font-display text-[16px] font-medium leading-snug line-clamp-1",
                )
                .children(recipe.title),
              h.p
                .class("text-xs text-muted-foreground")
                .children(recipeSummary(recipe)),
            ),
          h.div.class("flex items-center").children(
            h.button
              .attrs({ type: "button", "aria-label": "Remove meal" })
              .class(
                buttonClass(
                  { variant: "ghost", size: "sm" },
                  "h-8 w-8 p-0 text-muted-foreground/60 hover:text-destructive",
                ),
              )
              .on(
                "click",
                () => MenuPageMessage.ClickedRemoveMeal({ id: entry.idString }),
                { preventDefault: true },
              )
              .children(Icon(h, X)),
          ),
        )
    }

    const dayRow = (
      menu: Menu,
      day: number,
      entries: ReadonlyArray<MenuEntry>,
      dayNote: MenuDayNote | undefined,
    ) => {
      const isOver = model.over === day
      return DayNote(h, {
        key: `${menu.idString}:${day}`,
        props: { saved: dayNote?.note ?? "" },
        onEmit: {
          Saved: ({ note }) => MenuPageMessage.SavedNote({ day, note }),
        },
        view: (note) =>
          // On desktops each day is a row of the menu's agenda: the day and
          // its buttons in a column on the left, its meals and note beside
          // them. The grid places things; the DOM keeps the order the
          // keyboard follows
          h.div
            .key(`${day}`)
            .attr("role", "listitem")
            .class(
              cn(
                "py-2.5 md:py-4 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:items-start md:gap-x-6",
                isOver &&
                  "bg-primary-muted -mx-2 px-2 rounded-xl border-transparent",
              ),
            )
            .dropTarget({ accepts: [EntryType], dropEffect: "move" })
            .on("drop", ({ data }) => {
              const id = data[EntryType]
              return id === undefined
                ? undefined
                : MenuPageMessage.Dropped({ day, id })
            })
            .on("dragenter", MenuPageMessage.DraggedOver({ day }))
            .on("dragleave", MenuPageMessage.DraggedOut({ day }))
            .children(
              h.div
                .class("w-full flex items-center justify-between md:contents")
                .children(
                  h.div
                    .class(
                      "flex items-center gap-3 flex-1 md:col-start-1 md:row-start-1",
                    )
                    .children(
                      h.p
                        .class(
                          cn(
                            "font-display text-[20px] md:text-[22px] font-medium leading-tight tracking-tight",
                            isOver && "text-primary",
                          ),
                        )
                        .children(`Day ${day}`),
                    ),
                  h.div
                    .class(
                      "flex items-center md:col-start-1 md:row-start-2 md:mt-1.5 md:-ml-2",
                    )
                    .children(
                      note
                        .toggle(h.button)
                        .class(
                          buttonClass(
                            { variant: "ghost", size: "sm" },
                            iconButtonClass,
                          ),
                        )
                        .children(
                          Icon(
                            h,
                            note.hasNote ? MessageSquare : MessageSquarePlus,
                          ),
                        ),
                      h.button
                        .attrs({
                          type: "button",
                          "aria-label": "Add a meal",
                          "aria-haspopup": "dialog",
                        })
                        .class(
                          buttonClass(
                            { variant: "ghost", size: "sm" },
                            "h-8 w-8 p-0 text-primary hover:bg-primary hover:text-primary-foreground",
                          ),
                        )
                        .on("click", MenuPageMessage.ClickedAddMeal({ day }))
                        .children(Icon(h, Plus, { class: "w-4 h-4" })),
                    ),
                ),
              h.div
                .class("md:col-start-2 md:row-start-1 md:row-span-2")
                .children(
                  note.field
                    ? h.div
                        .class("mt-1.5 md:mt-0 md:mb-2 md:max-w-2xl")
                        .children(
                          note.field(h.textarea).class(dayNoteFieldClass),
                        )
                    : null,
                  entries.length > 0
                    ? h.div
                        .class(
                          "mt-1.5 space-y-1.5 md:mt-0 md:space-y-0 md:flex md:flex-wrap md:gap-2",
                        )
                        .children(entries.map(meal))
                    : null,
                  entries.length === 0 && !note.open
                    ? h.div
                        .class("pt-0.5 md:pt-0 md:flex md:h-15 md:items-center")
                        .children(
                          h.p
                            .class("text-sm text-muted-foreground")
                            .children("Nothing planned"),
                        )
                    : null,
                ),
            ),
      })
    }

    const details = ({ menu, entries, notes }: MenuDetailValue) => {
      const days =
        model.days !== null && model.days.over === menu.days
          ? model.days.value
          : String(menu.days)
      return h.div.class("pb-content").children(
        h.header.class("bg-background sticky top-bar-offset z-10").children(
          h.div.class("page-wide pt-3 pb-3 md:pt-6").children(
            h.div
              .class("flex items-center gap-2 -ml-2 md:-ml-3 md:min-h-11")
              .children(
                h.button
                  .attrs({ type: "button", "aria-label": "Back" })
                  .class(
                    buttonClass(
                      { variant: "ghost", size: "sm" },
                      "size-10 rounded-full",
                    ),
                  )
                  .on("click", MenuPageMessage.ClickedBack())
                  .children(Icon(h, ArrowLeft, { class: "w-5 h-5" })),
                h.h1
                  .class(
                    "font-display text-[22px] md:text-[32px] font-medium leading-tight tracking-tight line-clamp-2 flex-1",
                  )
                  .children(menu.name),
                h.button
                  .attrs({
                    type: "button",
                    id: planButtonId,
                    "aria-haspopup": "dialog",
                  })
                  .class(
                    buttonClass(
                      { variant: "outline", size: "sm" },
                      "h-10 rounded-full px-4 shadow-none",
                    ),
                  )
                  .on("click", MenuPageMessage.ClickedPlan())
                  .children(Icon(h, Calendar), "Plan"),
                options,
              ),
          ),
        ),
        h.main.class("page-wide py-2 flex flex-col gap-4").children(
          h.div
            .attr("role", "list")
            .class("divide-y divide-border")
            .children(
              Array.from({ length: Math.max(0, menu.days) }, (_, index) => {
                const day = index + 1
                return dayRow(
                  menu,
                  day,
                  entries.filter((entry) => entry.day === day),
                  notes.find((note) => note.day === day),
                )
              }),
            ),
          h.div.class("flex items-center").children(
            h.div.class("flex-1"),
            h.label.class("flex items-center gap-2").children(
              h.span.class("text-sm text-muted-foreground").children("Days"),
              h.input
                .attrs({ type: "number", min: "1", inputmode: "numeric" })
                .class(inputClass("w-16 bg-card"))
                .value(days)
                .on("input", ({ value }) =>
                  MenuPageMessage.UpdatedDays({ value }),
                )
                .on("blur", MenuPageMessage.CommittedDays())
                .on(
                  "keydown",
                  ({ key }) =>
                    key === "Enter"
                      ? MenuPageMessage.CommittedDays()
                      : undefined,
                  { preventDefault: true },
                ),
            ),
          ),
        ),
        SelectRecipeDrawer(h, {
          props: { open: model.pickerOpen },
          onEmit: {
            Selected: ({ recipe }) =>
              MenuPageMessage.SelectedRecipe({ recipe }),
            RequestedClose: () => MenuPageMessage.RequestedClosePicker(),
          },
        }),
        MealPlanDatePicker(h, {
          props: {
            target: MealPlanDatePickerTarget.Menu({ id: menu.idString }),
            open: model.datePickerOpen,
            anchor: planButtonId,
            align: "end",
          },
          onEmit: {
            Picked: () => MenuPageMessage.PickedDay(),
            RequestedClose: () => MenuPageMessage.RequestedCloseDatePicker(),
          },
        }),
      )
    }

    // Days open their note on mount, so the page waits for the first snapshot
    if (!AsyncResult.isSuccess(result)) return h.div
    return result.value === null ? notFound() : details(result.value)
  },
})

export const MenuPage = MenuPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      MenuById.layer,
      RemoveMenu.layer,
      SetMenuDays.layer,
      AddMenuEntry.layer,
      RemoveMenuEntry.layer,
      MoveMenuEntry.layer,
      SaveMenuDayNote.layer,
      Router.Back.layer,
    ),
  ),
)
