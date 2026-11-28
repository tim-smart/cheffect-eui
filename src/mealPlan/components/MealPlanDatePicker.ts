import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { generateUuidBytes } from "#domain/Id"
import {
  MealPlanEntryId,
  MealPlanEntryIdFromString,
} from "#domain/MealPlanEntry"
import { RecipeIdFromString } from "#domain/Recipe"
import { Command, Component, Query, UiSchema } from "@effect/ui"
import { Calendar, Popover } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { DateTime, Effect, Layer, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronLeft, ChevronRight } from "lucide"
import { writeEvent } from "../../database/services/EventLog.ts"
import { cn } from "../../lib/utils.ts"
import type { SettingsRepo } from "../../settings/services/Repo.ts"
import { mealPlanWeekStart } from "../../settings/services/Settings.ts"
import { MealPlanEntryEvent, mealPlanEntryDay } from "../services/Events.ts"
import { addMenuToMealPlan } from "../services/mealPlan.ts"

/**
 * What picking a day does: move an entry already on the plan, put a recipe
 * on it, or copy a menu onto it from that day. Ids are the canonical uuid
 * strings.
 */
export const MealPlanDatePickerTarget = UiSchema.TaggedEnum({
  Existing: { id: Schema.String, initialValue: Schema.DateTimeUtc },
  New: { recipeId: Schema.String },
  Menu: { id: Schema.String },
})
export type MealPlanDatePickerTarget = typeof MealPlanDatePickerTarget.Type

const decodeEntryId = Schema.decodeSync(MealPlanEntryIdFromString)
const decodeRecipeId = Schema.decodeSync(RecipeIdFromString)

const addToMealPlan = (target: MealPlanDatePickerTarget, day: DateTime.Utc) =>
  MealPlanDatePickerTarget.match(target, {
    Existing: ({ id }) => writeEvent(mealPlanEntryDay(decodeEntryId(id), day)),
    New: ({ recipeId }) =>
      writeEvent(
        MealPlanEntryEvent.set({
          id: MealPlanEntryId.make(generateUuidBytes()),
          day,
          recipeId: decodeRecipeId(recipeId),
        }),
      ),
    Menu: ({ id }) => addMenuToMealPlan(id, day),
  })

type AddToMealPlanServices = Effect.Services<ReturnType<typeof addToMealPlan>>

/** Writes the picked day for the target */
export class AddToMealPlan extends Command.Service<AddToMealPlan>()(
  "mealPlan/AddToMealPlan",
  { args: { target: MealPlanDatePickerTarget, day: Schema.DateTimeUtc } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AddToMealPlanServices>(),
      (context) =>
        ({ target, day }) =>
          addToMealPlan(target, day).pipe(
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}

/** The weekday the calendar's weeks start on, 0 for Sunday */
export class MealPlanWeekStart extends Query.StreamService<MealPlanWeekStart>()(
  "mealPlan/MealPlanWeekStart",
  { success: Schema.Finite },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<SettingsRepo>(),
      (context) => () =>
        mealPlanWeekStart.changes.pipe(
          Stream.map(Option.getOrElse((): number => 0)),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}

export const MealPlanDatePickerMessage = UiSchema.TaggedEnum({
  PickedCalendarDay: { day: Schema.DateTimeUtc },
  RequestedCalendarMonth: { month: Schema.DateTimeUtc },
  RequestedClosePopover: {},
  SettledPopover: { open: Schema.Boolean },
})

/**
 * `Picked` reports the day the target went on, once its write has started;
 * the popover asks to close at the same time, so a consumer usually closes
 * it and its menu on `Picked` alone. `RequestedClose` is Escape or a press
 * outside.
 */
export const MealPlanDatePickerEvents = UiSchema.TaggedEnum({
  Picked: { day: Schema.DateTimeUtc },
  RequestedClose: {},
})

export const MealPlanDatePickerProps = Schema.Struct({
  target: MealPlanDatePickerTarget,
  open: Schema.Boolean,
  /** The `id` of the element the calendar opens against, such as the
   * button of the menu that opened it */
  anchor: Schema.String,
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
})
export type MealPlanDatePickerProps = typeof MealPlanDatePickerProps.Type

const today = () =>
  DateTime.nowUnsafe().pipe(DateTime.setZone(DateTime.zoneMakeLocal()))

const monthOf = (day: DateTime.DateTime) =>
  DateTime.removeTime(day).pipe(DateTime.startOf("month"))

const navButton = cn(
  buttonClass({ variant: "outline" }),
  "absolute top-0 h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100",
)

/**
 * A calendar in a popover for putting a recipe or a menu on the meal plan,
 * or moving an entry to another day. The consumer owns `open` and opens it
 * from its own control, usually a menu item, with `anchor` naming the
 * element it shows against.
 */
export const MealPlanDatePickerNoDeps = Html.component({
  name: "MealPlanDatePicker",
  props: MealPlanDatePickerProps,
  // The month the user paged to; `null` shows the target's month or this one
  model: Schema.Struct({ month: Schema.NullOr(Schema.DateTimeUtc) }),
  message: MealPlanDatePickerMessage,
  events: MealPlanDatePickerEvents,
  queries: {
    weekStart: { query: MealPlanWeekStart, args: () => ({}), restore: false },
  },
}).make({
  init: () => ({ month: null }),
  update: {
    PickedCalendarDay: ($, { day }) =>
      $.evolve({ month: null })
        .run(AddToMealPlan.make({ target: $.props.target, day }))
        .emit(MealPlanDatePickerEvents.Picked({ day })),
    RequestedCalendarMonth: ($, { month }) => $.evolve({ month }),
    RequestedClosePopover: ($) =>
      $.model.month === null
        ? $.emit(MealPlanDatePickerEvents.RequestedClose())
        : $.evolve({ month: null }).emit(
            MealPlanDatePickerEvents.RequestedClose(),
          ),
    SettledPopover: ($) => $.model,
  },
  view: (h, model) => {
    const target = h.props.target
    const selected = target._tag === "Existing" ? target.initialValue : null
    const now = today()
    const month = model.month ?? monthOf(selected ?? now)
    const weekStart = AsyncResult.isSuccess(h.queries.weekStart)
      ? h.queries.weekStart.value
      : 0

    return Popover(h, {
      props: {
        open: h.props.open,
        modal: true,
        anchor: h.props.anchor,
        side: "bottom",
        align: h.props.align ?? "center",
        sideOffset: 4,
        collisionPadding: 8,
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => MealPlanDatePickerMessage.RequestedClosePopover(),
        Settled: ({ open }) =>
          MealPlanDatePickerMessage.SettledPopover({ open }),
      },
      // The portal is in the top layer, so its place here doesn't matter
      view: (popover) =>
        h.div.class("contents").children(
          popover.portal(h.dialog)?.children(
            popover
              .positioner(h.div)
              .class("z-50")
              .children(
                popover
                  .popup(h.div)
                  .attr("aria-label", "Choose a day")
                  .class(
                    "w-auto rounded-md border border-border bg-popover p-0 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                  )
                  .children(
                    Calendar(h, {
                      props: {
                        value: selected,
                        month,
                        today: now,
                        firstDayOfWeek: weekStart as 0 | 1 | 2 | 3 | 4 | 5 | 6,
                      },
                      onEmit: {
                        Picked: ({ date }) =>
                          MealPlanDatePickerMessage.PickedCalendarDay({
                            day: date,
                          }),
                        RequestedMonth: ({ month }) =>
                          MealPlanDatePickerMessage.RequestedCalendarMonth({
                            month,
                          }),
                      },
                      view: (calendar) =>
                        calendar.root(h.div.class("p-3")).children(
                          h.div.class("relative").children(
                            calendar
                              .previous(h.button)
                              .attr("aria-label", "Previous month")
                              .class(navButton, "left-1")
                              .children(
                                Icon(h, ChevronLeft, { class: "h-4 w-4" }),
                              ),
                            calendar
                              .next(h.button)
                              .attr("aria-label", "Next month")
                              .class(navButton, "right-1")
                              .children(
                                Icon(h, ChevronRight, { class: "h-4 w-4" }),
                              ),
                            calendar.months.map((shown) =>
                              h.div
                                .key(DateTime.formatIsoDateUtc(shown.month))
                                .class("space-y-4")
                                .children(
                                  shown
                                    .heading(h.div)
                                    .class(
                                      "flex justify-center items-center h-7 text-sm font-medium",
                                    )
                                    .children(shown.title),
                                  shown
                                    .grid(h.table)
                                    .class("w-full border-collapse")
                                    .children(
                                      h.thead(
                                        h.tr.class("flex").children(
                                          calendar.weekdays.map(
                                            (weekday, index) =>
                                              calendar
                                                .weekday({
                                                  element: h.th,
                                                  index,
                                                })
                                                .key(String(index))
                                                .attr("abbr", weekday.long)
                                                .class(
                                                  "text-muted-foreground rounded-md w-9 font-normal text-[0.8rem]",
                                                )
                                                .children(
                                                  weekday.short.slice(0, 2),
                                                ),
                                          ),
                                        ),
                                      ),
                                      h.tbody(
                                        shown.weeks.map((week) =>
                                          h.tr
                                            .key(
                                              DateTime.formatIsoDateUtc(
                                                week[0]!,
                                              ),
                                            )
                                            .class("flex w-full mt-2")
                                            .children(
                                              week.map((date) =>
                                                shown
                                                  .cell({ element: h.td, date })
                                                  .key(
                                                    DateTime.formatIsoDateUtc(
                                                      date,
                                                    ),
                                                  )
                                                  .class(
                                                    "h-9 w-9 text-center text-sm p-0 relative focus-within:relative focus-within:z-20",
                                                  )
                                                  .children(
                                                    shown
                                                      .day({
                                                        element: h.button,
                                                        date,
                                                      })
                                                      .class(
                                                        buttonClass({
                                                          variant: "ghost",
                                                        }),
                                                        "h-9 w-9 p-0 font-normal hover:bg-primary hover:text-primary-foreground data-[today]:bg-accent data-[today]:text-accent-foreground data-[outside-month]:text-muted-foreground data-[outside-month]:opacity-50 data-[selected]:bg-primary data-[selected]:text-primary-foreground data-[selected]:opacity-100",
                                                      )
                                                      .children(
                                                        String(
                                                          DateTime.getPartUtc(
                                                            date,
                                                            "day",
                                                          ),
                                                        ),
                                                      ),
                                                  ),
                                              ),
                                            ),
                                        ),
                                      ),
                                    ),
                                ),
                            ),
                          ),
                        ),
                    }),
                  ),
              ),
          ),
        ),
    })
  },
})

export const MealPlanDatePicker = MealPlanDatePickerNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(AddToMealPlan.layer, MealPlanWeekStart.layer),
  ),
)
