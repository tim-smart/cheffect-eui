import { MealPlanRepo } from "@/MealPlan/Repo"
import { adjustWeek, viewedWeek, weekStream } from "@/MealPlan/mealPlan"
import type { RecipeRepo } from "@/Recipes/Repo"
import { mealPlanWeekStart } from "@/Settings"
import type { SettingsRepo } from "@/Settings/Repo"
import { MealPlanDayNote } from "@/domain/MealPlanDayNote"
import { MealPlanEntry } from "@/domain/MealPlanEntry"
import { Query } from "@effect/ui"
import { DateTime, Effect, Option, Schema, Stream } from "effect"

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
