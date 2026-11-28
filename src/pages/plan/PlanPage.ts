import { DayNote, dayNoteFieldClass } from "#components/DayNote"
import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { generateUuidBytes } from "#domain/Id"
import { MealPlanDayNote } from "#domain/MealPlanDayNote"
import { MealPlanEntry, MealPlanEntryId } from "#domain/MealPlanEntry"
import { Recipe, RecipeId } from "#domain/Recipe"
import type { MealPlanWeekValue } from "#queries/mealPlan/MealPlanWeek"
import { MealPlanWeek } from "#queries/mealPlan/MealPlanWeek"
import { Command, Component, Head, UiSchema, type View } from "@effect/ui"
import { Menu } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { DateTime, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eraser,
  MessageSquare,
  MessageSquarePlus,
  MoreVertical,
  Plus,
  Trash,
} from "lucide"
import { writeEvent, writeEvents } from "../../database/services/EventLog.ts"
import { AddToGroceriesButton } from "../../groceries/components/AddToGroceriesButton.ts"
import { cn } from "../../lib/utils.ts"
import { confirm, writer } from "../../lib/writes.ts"
import {
  MealPlanDatePicker,
  MealPlanDatePickerTarget,
} from "../../mealPlan/components/MealPlanDatePicker.ts"
import {
  MealPlanDayNoteEvent,
  MealPlanEntryEvent,
  mealPlanDayNoteUpdate,
} from "../../mealPlan/services/Events.ts"
import { MealPlanRepo, latestNoteByDay } from "../../mealPlan/services/Repo.ts"
import { currentWeek, viewedWeek } from "../../mealPlan/services/mealPlan.ts"
import { SelectRecipeDrawer } from "../../recipes/components/Drawer.ts"
import {
  RecipeThumbnail,
  recipeSummary,
} from "../../recipes/components/List.ts"
import { recipeHref } from "../../routes.ts"

/** Moves the meal plan a week back or forward, or to this week */
export class ShowMealPlanWeek extends Command.Service<ShowMealPlanWeek>()(
  "mealPlan/ShowMealPlanWeek",
  { args: { week: Schema.Literals(["previous", "next", "current"]) } },
) {
  static readonly layer = this.toLayer(({ week }) =>
    Effect.sync(() => {
      switch (week) {
        case "previous":
          return viewedWeek.update(DateTime.subtract({ weeks: 1 }))
        case "next":
          return viewedWeek.update(DateTime.add({ weeks: 1 }))
        case "current":
          return viewedWeek.set(currentWeek())
      }
    }),
  )
}
export class AddMealPlanEntry extends Command.Service<AddMealPlanEntry>()(
  "mealPlan/AddMealPlanEntry",
  { args: { day: Schema.DateTimeUtc, recipeId: RecipeId } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({
        day,
        recipeId,
      }: {
        readonly day: DateTime.Utc
        readonly recipeId: RecipeId
      }) =>
        writeEvent(
          MealPlanEntryEvent.set({
            id: MealPlanEntryId.make(generateUuidBytes()),
            day,
            recipeId,
          }),
        ),
    ),
  )
}
export class RemoveMealPlanEntry extends Command.Service<RemoveMealPlanEntry>()(
  "mealPlan/RemoveMealPlanEntry",
  { args: { id: MealPlanEntryId } },
) {
  static readonly layer = this.toLayer(
    writer(({ id }: { readonly id: MealPlanEntryId }) =>
      writeEvent(MealPlanEntryEvent.remove({ id })),
    ),
  )
}
/** Asks, then removes every meal and note of the week from `startDay` */
export class ClearMealPlanWeek extends Command.Service<ClearMealPlanWeek>()(
  "mealPlan/ClearMealPlanWeek",
  { args: { startDay: Schema.DateTimeUtc } },
) {
  static readonly layer = this.toLayer(
    writer(({ startDay }: { readonly startDay: DateTime.Utc }) =>
      Effect.gen(function* () {
        if (!(yield* confirm("Are you sure you want to clear this week?"))) {
          return
        }
        const week = yield* MealPlanRepo.use((repo) => repo.week(startDay))
        yield* writeEvents([
          ...week.entries.map((entry) =>
            MealPlanEntryEvent.remove({ id: entry.id }),
          ),
          ...week.notes.map((note) =>
            MealPlanDayNoteEvent.remove({ id: note.id }),
          ),
        ])
      }),
    ),
  )
}
/**
 * Writes a day's note as typed: an empty one removes the day's note, and one
 * that hasn't changed writes nothing
 */
export class SaveMealPlanDayNote extends Command.Service<SaveMealPlanDayNote>()(
  "mealPlan/SaveMealPlanDayNote",
  { args: { day: Schema.DateTimeUtc, note: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({ day, note }: { readonly day: DateTime.Utc; readonly note: string }) =>
        Effect.gen(function* () {
          const trimmed = note.trim()
          const existing = latestNoteByDay(
            yield* MealPlanRepo.use((repo) => repo.notes),
          ).get(DateTime.formatIsoDate(day))
          if (trimmed.length === 0) {
            if (existing) {
              yield* writeEvent(
                MealPlanDayNoteEvent.remove({ id: existing.id }),
              )
            }
            return
          }
          if (existing) {
            if (existing.note === trimmed) return
            yield* writeEvent(
              mealPlanDayNoteUpdate({
                ...existing,
                note: trimmed,
                updatedAt: yield* DateTime.now,
              }),
            )
            return
          }
          yield* writeEvent(
            MealPlanDayNoteEvent.set(
              MealPlanDayNote.fromForm({ day, note: trimmed }),
            ),
          )
        }),
    ),
  )
}

const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]

const Direction = Schema.Literals(["back", "forward"])

const SwipeStart = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  pointerId: Schema.Finite,
})

export const PlanPageMessage = UiSchema.TaggedEnum({
  FailedPhoto: { id: Schema.String },
  ClickedPreviousWeek: {},
  ClickedNextWeek: {},
  ClickedToday: {},
  PressedSwipe: {
    x: Schema.Finite,
    y: Schema.Finite,
    pointerId: Schema.Finite,
  },
  ReleasedSwipe: {
    x: Schema.Finite,
    y: Schema.Finite,
    pointerId: Schema.Finite,
  },
  CancelledSwipe: {},
  ClickedAddMeal: { day: Schema.DateTimeUtc },
  SelectedRecipe: { recipe: Recipe },
  RequestedClosePicker: {},
  RequestedOpenMealMenu: { triggerId: Schema.NullOr(Schema.String) },
  RequestedCloseMealMenu: {},
  PickedMealAction: { value: Schema.String },
  PickedDay: {},
  RequestedCloseDatePicker: {},
  RequestedOpenWeekMenu: {},
  RequestedCloseWeekMenu: {},
  PickedWeekAction: { value: Schema.String },
  SavedNote: { day: Schema.DateTimeUtc, note: Schema.String },
})

type Msg = typeof PlanPageMessage.Type
type MealTrigger = (entry: MealPlanEntry) => View.Content<Msg>

const mealTriggerId = (entry: MealPlanEntry) => `meal-${entry.idString}`

const mealMenuItems = [
  { value: "change-day", label: "Change day" },
  { value: "remove", label: "Remove" },
]

const weekMenuItems = [{ value: "clear", label: "Clear week" }]

const menuPopupClass =
  "min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95"

const menuItemClass = (destructive = false) =>
  cn(
    "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0",
    destructive
      ? "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive dark:data-[highlighted]:bg-destructive/20"
      : "[&_svg]:text-muted-foreground",
  )

const iconButtonClass = "h-8 w-8 p-0 text-muted-foreground"

const weekDays = (startDay: DateTime.Utc) =>
  Array.from({ length: 7 }, (_, i) => DateTime.add(startDay, { days: i }))

const isCurrentWeek = (week: MealPlanWeekValue) =>
  DateTime.isGreaterThanOrEqualTo(week.today, week.startDay) &&
  DateTime.isLessThanOrEqualTo(
    week.today,
    DateTime.add(week.startDay, { days: 6 }),
  )

const shortDate = DateTime.formatUtc({ month: "short", day: "numeric" })

export const PlanPageNoDeps = Html.component({
  name: "PlanPage",
  model: Schema.Struct({
    /** Which way the week list last slid in */
    direction: Schema.NullOr(Direction),
    swipe: Schema.NullOr(SwipeStart),
    /** The day the recipe drawer adds to; kept while it closes */
    pickerDay: Schema.NullOr(Schema.DateTimeUtc),
    pickerOpen: Schema.Boolean,
    mealMenu: Schema.Struct({
      open: Schema.Boolean,
      triggerId: Schema.NullOr(Schema.String),
    }),
    /** The meal whose day is being changed; kept while the calendar closes */
    datePicker: Schema.NullOr(
      Schema.Struct({
        entryId: Schema.String,
        day: Schema.DateTimeUtc,
        anchor: Schema.String,
      }),
    ),
    datePickerOpen: Schema.Boolean,
    weekMenuOpen: Schema.Boolean,
    /** The recipes whose photo failed to load, by id string */
    failedPhotos: Schema.Array(Schema.String),
  }),
  message: PlanPageMessage,
  queries: {
    week: { query: MealPlanWeek, args: () => ({}), restore: false },
  },
  restore: (model) => ({
    ...model,
    swipe: null,
    pickerOpen: false,
    mealMenu: { open: false, triggerId: null },
    datePickerOpen: false,
    weekMenuOpen: false,
  }),
}).make({
  init: () => ({
    direction: null,
    swipe: null,
    pickerDay: null,
    pickerOpen: false,
    mealMenu: { open: false, triggerId: null },
    datePicker: null,
    datePickerOpen: false,
    weekMenuOpen: false,
    failedPhotos: [],
  }),
  update: ($, message) => {
    const week = AsyncResult.isSuccess($.queries.week)
      ? $.queries.week.value
      : undefined
    const previous = () =>
      $.evolve({ direction: "back" }).run(
        ShowMealPlanWeek.make({ week: "previous" }),
      )
    const next = () =>
      $.evolve({ direction: "forward" }).run(
        ShowMealPlanWeek.make({ week: "next" }),
      )
    const mealFor = (triggerId: string | null) =>
      week?.entries.find((entry) => mealTriggerId(entry) === triggerId)

    return PlanPageMessage.match(message, {
      FailedPhoto: ({ id }) =>
        $.model.failedPhotos.includes(id)
          ? $.model
          : $.evolve({ failedPhotos: (ids) => [...ids, id] }),
      ClickedPreviousWeek: previous,
      ClickedNextWeek: next,
      ClickedToday: () =>
        $.evolve({
          direction:
            week && DateTime.isLessThan(week.today, week.startDay)
              ? "back"
              : "forward",
        }).run(ShowMealPlanWeek.make({ week: "current" })),
      PressedSwipe: (start) => $.evolve({ swipe: start }),
      ReleasedSwipe: ({ x, y, pointerId }) => {
        const start = $.model.swipe
        if (start === null || start.pointerId !== pointerId) {
          return $.model
        }
        const dx = x - start.x
        const dy = y - start.y
        const swiped = Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)
        if (!swiped) return $.evolve({ swipe: null })
        return dx < 0
          ? next().evolve({ swipe: null })
          : previous().evolve({ swipe: null })
      },
      CancelledSwipe: () => $.evolve({ swipe: null }),
      ClickedAddMeal: ({ day }) =>
        $.evolve({ pickerDay: day, pickerOpen: true }),
      SelectedRecipe: ({ recipe }) => {
        const day = $.model.pickerDay
        const closed = $.evolve({ pickerOpen: false })
        return day === null
          ? closed
          : closed.run(AddMealPlanEntry.make({ day, recipeId: recipe.id }))
      },
      RequestedClosePicker: () => $.evolve({ pickerOpen: false }),
      RequestedOpenMealMenu: ({ triggerId }) =>
        $.evolve({ mealMenu: { open: true, triggerId } }),
      RequestedCloseMealMenu: () =>
        $.evolve({ mealMenu: { open: false, triggerId: null } }),
      PickedMealAction: ({ value }) => {
        const triggerId = $.model.mealMenu.triggerId
        const entry = mealFor(triggerId)
        const closed = $.evolve({ mealMenu: { open: false, triggerId: null } })
        if (entry === undefined || triggerId === null) return closed
        if (value === "remove") {
          return closed.run(RemoveMealPlanEntry.make({ id: entry.id }))
        }
        return closed.evolve({
          datePicker: {
            entryId: entry.idString,
            day: entry.day,
            anchor: triggerId,
          },
          datePickerOpen: true,
        })
      },
      PickedDay: () => $.evolve({ datePickerOpen: false }),
      RequestedCloseDatePicker: () => $.evolve({ datePickerOpen: false }),
      RequestedOpenWeekMenu: () => $.evolve({ weekMenuOpen: true }),
      RequestedCloseWeekMenu: () => $.evolve({ weekMenuOpen: false }),
      PickedWeekAction: () => {
        const closed = $.evolve({ weekMenuOpen: false })
        return week === undefined
          ? closed
          : closed.run(ClearMealPlanWeek.make({ startDay: week.startDay }))
      },
      SavedNote: ({ day, note }) =>
        $.run(SaveMealPlanDayNote.make({ day, note })),
    })
  },
  head: () => [Head.title("Meal Plan")],
  view: (h, model) => {
    const result = h.queries.week
    const week = AsyncResult.isSuccess(result) ? result.value : undefined

    const weekMenu = Menu(h, {
      props: { open: model.weekMenuOpen, items: weekMenuItems, align: "end" },
      onEmit: {
        RequestedOpen: () => PlanPageMessage.RequestedOpenWeekMenu(),
        RequestedClose: () => PlanPageMessage.RequestedCloseWeekMenu(),
        Picked: ({ value }) => PlanPageMessage.PickedWeekAction({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div(
          menu
            .trigger({ element: h.button })
            .attr("aria-label", "Week options")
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
                    .item({ element: h.div, value: "clear" })
                    .class(menuItemClass())
                    .children(Icon(h, Eraser), "Clear week"),
                ),
            ),
        ),
    })

    // One menu for every meal of the week, opened against the trigger that
    // was pressed
    const withMealMenu = (week: MealPlanWeekValue) =>
      Menu(h, {
        key: "meal",
        props: {
          open: model.mealMenu.open,
          triggerId: model.mealMenu.triggerId,
          items: mealMenuItems,
          align: "end",
        },
        onEmit: {
          RequestedOpen: ({ triggerId }) =>
            PlanPageMessage.RequestedOpenMealMenu({ triggerId }),
          RequestedClose: () => PlanPageMessage.RequestedCloseMealMenu(),
          Picked: ({ value }) => PlanPageMessage.PickedMealAction({ value }),
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined,
        },
        view: (menu) => {
          const trigger = (entry: MealPlanEntry) =>
            menu
              .trigger({ element: h.button.attr("id", mealTriggerId(entry)) })
              .attr("aria-label", "Meal options")
              .class(
                buttonClass({ variant: "ghost", size: "sm" }, iconButtonClass),
              )
              .children(Icon(h, MoreVertical, { class: "w-4 h-4" }))
          const popup = menu
            .positioner(h.div)
            .class("z-50")
            .children(
              menu
                .popup(h.div)
                .class(menuPopupClass)
                .children(
                  menu
                    .item({ element: h.div, value: "change-day" })
                    .class(menuItemClass())
                    .children(Icon(h, Calendar), "Change day"),
                  menu
                    .item({ element: h.div, value: "remove" })
                    .class(menuItemClass(true))
                    .children(Icon(h, Trash), "Remove"),
                ),
            )
          return h.div.children(weekList(week, trigger), popup)
        },
      })

    const meal = (entry: MealPlanEntry, trigger: MealTrigger) => {
      const { recipe } = entry
      return h.div
        .key(entry.idString)
        .class(
          "flex items-center gap-3 rounded-xl bg-card p-1.5 pr-1 transition-colors has-[a:active]:bg-muted md:w-80 md:hover:bg-muted",
        )
        .children(
          h.a
            .attr("href", recipeHref(recipe.idString))
            .class(
              "flex flex-1 min-w-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            )
            .children(
              RecipeThumbnail(h, recipe, "w-12 h-12 rounded-lg bg-muted", {
                failed: model.failedPhotos,
                onError: (id) => PlanPageMessage.FailedPhoto({ id }),
              }),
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
            ),
          trigger(entry),
        )
    }

    const dayRow = (
      date: DateTime.Utc,
      entries: ReadonlyArray<MealPlanEntry>,
      dayNote: MealPlanDayNote | undefined,
      today: DateTime.Utc,
      trigger: MealTrigger,
    ) => {
      const iso = DateTime.formatIsoDate(date)
      const isToday = DateTime.Equivalence(date, today)
      const weekDay = DateTime.toPartsUtc(date).weekDay
      return DayNote(h, {
        key: iso,
        props: { saved: dayNote?.note ?? "" },
        onEmit: {
          Saved: ({ note }) => PlanPageMessage.SavedNote({ day: date, note }),
        },
        view: (note) =>
          // On desktops each day is a row of the week's agenda: the day and
          // its buttons in a column on the left, its meals and note beside
          // them. The grid places things; the DOM keeps the order the
          // keyboard follows
          h.div
            .key(iso)
            .attr("role", "listitem")
            .class(
              "py-2.5 md:py-4 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:items-start md:gap-x-6",
            )
            .children(
              h.div
                .class("w-full flex items-center justify-between md:contents")
                .children(
                  h.div
                    .class(
                      "flex items-center gap-3 flex-1 md:col-start-1 md:row-start-1",
                    )
                    .children(
                      h.div
                        .class(
                          "flex items-baseline gap-2 md:flex-col md:items-start md:gap-0.5",
                        )
                        .children(
                          h.p
                            .class(
                              cn(
                                "font-display text-[20px] md:text-[22px] font-medium leading-tight tracking-tight",
                                isToday && "text-primary",
                              ),
                            )
                            .children(dayNames[weekDay] ?? ""),
                          h.p
                            .class(
                              cn(
                                "text-[13px] md:text-sm",
                                isToday
                                  ? "text-primary"
                                  : "text-muted-foreground",
                              ),
                            )
                            .children(
                              shortDate(date) + (isToday ? " • Today" : ""),
                            ),
                        ),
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
                        .on(
                          "click",
                          PlanPageMessage.ClickedAddMeal({ day: date }),
                        )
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
                        .children(entries.map((entry) => meal(entry, trigger)))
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

    const weekList = (week: MealPlanWeekValue, trigger: MealTrigger) => {
      const notesByDay = latestNoteByDay(week.notes)
      return h.div
        .key(DateTime.formatIsoDate(week.startDay))
        .class(
          model.direction === null
            ? ""
            : cn(
                "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.25,1,0.5,1)]",
                model.direction === "forward"
                  ? "motion-safe:slide-in-from-right-4"
                  : "motion-safe:slide-in-from-left-4",
              ),
        )
        .children(
          h.div
            .attr("role", "list")
            .class("divide-y divide-border")
            .children(
              weekDays(week.startDay).map((date) =>
                dayRow(
                  date,
                  week.entries.filter((entry) =>
                    DateTime.Equivalence(entry.day, date),
                  ),
                  notesByDay.get(DateTime.formatIsoDate(date)),
                  week.today,
                  trigger,
                ),
              ),
            ),
        )
    }

    const weekNav = (week: MealPlanWeekValue | undefined) =>
      h.div
        .class("max-w-lg mx-auto md:mx-0 flex items-center justify-between")
        .children(
          h.button
            .attrs({ type: "button", "aria-label": "Previous week" })
            .class(buttonClass({ variant: "ghost", size: "sm" }, "h-8 w-8 p-0"))
            .on("click", PlanPageMessage.ClickedPreviousWeek())
            .children(Icon(h, ChevronLeft)),
          h.div
            .class("text-center flex-1 flex flex-col items-center gap-0.5")
            .children(
              h.h2
                .class("text-sm font-medium")
                .children(
                  week === undefined
                    ? ""
                    : `${shortDate(week.startDay)} - ${shortDate(DateTime.add(week.startDay, { days: 6 }))}`,
                ),
              week === undefined || isCurrentWeek(week)
                ? h.span
                    .class(
                      "inline-flex items-center h-6 text-xs text-muted-foreground",
                    )
                    .children(week === undefined ? "" : "This week")
                : h.button
                    .attr("type", "button")
                    .class(
                      buttonClass(
                        { variant: "outline", size: "xs" },
                        "text-primary border-primary/40 hover:text-primary hover:bg-primary/10",
                      ),
                    )
                    .on("click", PlanPageMessage.ClickedToday())
                    .children("Today"),
            ),
          h.button
            .attrs({ type: "button", "aria-label": "Next week" })
            .class(buttonClass({ variant: "ghost" }, "h-8 w-8 p-0"))
            .on("click", PlanPageMessage.ClickedNextWeek())
            .children(Icon(h, ChevronRight)),
        )

    return h.div.class("pb-content").children(
      h.header.class("bg-background sticky top-bar-offset z-10").children(
        h.div.class("page-wide pt-3 pb-2 md:pt-6").children(
          h.div
            .class("flex items-center justify-between mb-2 md:min-h-11")
            .children(
              h.div
                .class("flex items-center gap-2")
                .children(
                  h.h1
                    .class(
                      "font-display text-[26px] md:text-[32px] md:leading-none font-medium tracking-tight",
                    )
                    .children("Meal Plan"),
                ),
              h.div.class("flex-1"),
              h.div.class("flex items-center gap-2").children(
                AddToGroceriesButton(h, {
                  key: "groceries",
                  props: {
                    recipes: week?.entries.map((entry) => entry.recipe) ?? [],
                  },
                }),
                weekMenu,
              ),
            ),
          weekNav(week),
        ),
      ),
      // A horizontal swipe changes the week; `pan-y` leaves vertical
      // scrolling to the browser and sends the rest of the touch here
      h.main
        .class("page-wide py-2 touch-pan-y")
        .on("pointerdown", ({ x, y, pointerId, pointerType }) =>
          pointerType === "touch"
            ? PlanPageMessage.PressedSwipe({ x, y, pointerId })
            : undefined,
        )
        .on("pointerup", ({ x, y, pointerId, pointerType }) =>
          pointerType === "touch" && model.swipe !== null
            ? PlanPageMessage.ReleasedSwipe({ x, y, pointerId })
            : undefined,
        )
        .on("pointercancel", () =>
          model.swipe !== null ? PlanPageMessage.CancelledSwipe() : undefined,
        )
        // Days open their note on mount, so wait for the first snapshot
        .children(week === undefined ? null : withMealMenu(week)),
      SelectRecipeDrawer(h, {
        props: { open: model.pickerOpen },
        onEmit: {
          Selected: ({ recipe }) => PlanPageMessage.SelectedRecipe({ recipe }),
          RequestedClose: () => PlanPageMessage.RequestedClosePicker(),
        },
      }),
      model.datePicker === null
        ? null
        : MealPlanDatePicker(h, {
            props: {
              target: MealPlanDatePickerTarget.Existing({
                id: model.datePicker.entryId,
                initialValue: model.datePicker.day,
              }),
              open: model.datePickerOpen,
              anchor: model.datePicker.anchor,
              align: "end",
            },
            onEmit: {
              Picked: () => PlanPageMessage.PickedDay(),
              RequestedClose: () => PlanPageMessage.RequestedCloseDatePicker(),
            },
          }),
    )
  },
})

export const PlanPage = PlanPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      MealPlanWeek.layer,
      ShowMealPlanWeek.layer,
      AddMealPlanEntry.layer,
      RemoveMealPlanEntry.layer,
      ClearMealPlanWeek.layer,
      SaveMealPlanDayNote.layer,
    ),
  ),
)
