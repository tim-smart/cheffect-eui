import { Command, Query } from "@effect/ui"
import { DateTime, Effect, Option, Schema, Stream } from "effect"
import { MealPlanDayNote } from "@/domain/MealPlanDayNote"
import { MealPlanEntry, MealPlanEntryId } from "@/domain/MealPlanEntry"
import { RecipeId } from "@/domain/Recipe"
import { writeEvent, writeEvents } from "@/EventLog"
import { generateUuidBytes } from "@/lib/Id"
import {
  MealPlanDayNoteEvent,
  MealPlanEntryEvent,
  mealPlanDayNoteUpdate,
} from "@/MealPlan/Events"
import {
  adjustWeek,
  currentWeek,
  viewedWeek,
  weekStream,
} from "@/MealPlan/mealPlan"
import { latestNoteByDay, MealPlanRepo } from "@/MealPlan/Repo"
import type { RecipeRepo } from "@/Recipes/Repo"
import { mealPlanWeekStart } from "@/Settings"
import type { SettingsRepo } from "@/Settings/Repo"

/** Today, at midnight in this time zone */
export const today = (): DateTime.Utc =>
  DateTime.nowUnsafe().pipe(
    DateTime.setZone(DateTime.zoneMakeLocal()),
    DateTime.removeTime,
  )

export const MealPlanWeekValue = Schema.Struct({
  /** The first day shown, on the weekday the user's weeks start on */
  startDay: Schema.DateTimeUtc,
  today: Schema.DateTimeUtc,
  /** By day, then recipe title */
  entries: Schema.Array(MealPlanEntry),
  /** By day, then newest first */
  notes: Schema.Array(MealPlanDayNote),
})
export type MealPlanWeekValue = typeof MealPlanWeekValue.Type

/**
 * The week the meal plan shows: the viewed week moved to the user's first
 * weekday, with its meals and day notes. Follows the EventLog, the week
 * setting and the viewed week, which the assistant reads too.
 */
export class MealPlanWeek extends Query.StreamService<MealPlanWeek>()(
  "mealPlan/MealPlanWeek",
  { success: MealPlanWeekValue },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<MealPlanRepo | RecipeRepo | SettingsRepo>(),
      (context) => () =>
        viewedWeek.changes.pipe(
          Stream.zipLatest(
            mealPlanWeekStart.changes.pipe(
              Stream.map(Option.getOrElse((): number => 0)),
            ),
          ),
          Stream.map(([week, weekStartsOn]) => adjustWeek(week, weekStartsOn)),
          Stream.changesWith((a: DateTime.Utc, b: DateTime.Utc) =>
            DateTime.Equivalence(a, b),
          ),
          Stream.switchMap((startDay) =>
            weekStream(startDay).pipe(
              Stream.map(({ entries, notes }) => ({
                startDay,
                today: today(),
                entries,
                notes,
              })),
            ),
          ),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}

// Writes
//
// A write that fails is logged, as the reference app did, and the plan shows
// what was written.

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>

const writer = <Args, R extends WriteServices | MealPlanRepo>(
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
