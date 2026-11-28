import { generateUuidBytes } from "#domain/Id"
import { MealPlanDayNote } from "#domain/MealPlanDayNote"
import { MealPlanEntryId } from "#domain/MealPlanEntry"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { writeEvent } from "../../database/services/EventLog.ts"
import * as Cell from "../../lib/Cell.ts"
import { menuByIdStream } from "../../menus/services/menus.ts"
import { recipesStream } from "../../recipes/services/runtime.ts"
import {
  MealPlanDayNoteEvent,
  mealPlanDayNoteUpdate,
  MealPlanEntryEvent,
} from "./Events.ts"
import {
  latestNoteByDay,
  MealPlanRepo,
  weekEntries,
  weekNotes,
} from "./Repo.ts"

// The week being viewed

/** The start of the calendar week containing today */
export const currentWeek = (): DateTime.Utc =>
  DateTime.nowUnsafe().pipe(
    DateTime.setZone(DateTime.zoneMakeLocal()),
    DateTime.startOf("week"),
    DateTime.removeTime,
  )

/** The week the meal plan page shows, kept while the user is elsewhere and
 * read by the assistant */
export const viewedWeek: Cell.Cell<DateTime.Utc> = Cell.of(currentWeek())

/** The first day shown for `week`, moved to the day the week starts on */
export const adjustWeek = (week: DateTime.Utc, weekStartsOn: number) => {
  const today = new Date().getDay()
  return DateTime.add(week, {
    days: today < weekStartsOn ? weekStartsOn - 7 : weekStartsOn,
  })
}

// Reads

const entriesStream = MealPlanRepo.useSync((_) => _.entriesStream).pipe(
  Stream.unwrap,
)
const notesStream = MealPlanRepo.useSync((_) => _.notesStream).pipe(
  Stream.unwrap,
)

/** The week from `startDay`: its entries with their recipes, and its notes */
export const weekStream = (startDay: DateTime.Utc) =>
  entriesStream.pipe(
    Stream.zipLatest(recipesStream),
    Stream.zipLatest(notesStream),
    Stream.map(([[entries, recipes], notes]) => ({
      entries: weekEntries(entries, recipes, startDay),
      notes: weekNotes(notes, startDay),
    })),
  )

// Writes

export const addMenuToMealPlan = Effect.fnUntraced(function* (
  menuId: string,
  startDate: DateTime.Utc,
) {
  // Only what the menu shows: entries and notes past its last day stay off
  // the plan.
  const menu = yield* Stream.runHead(menuByIdStream(menuId)).pipe(
    Effect.map(Option.flatten),
  )
  if (Option.isNone(menu)) return
  const { entries, notes: dayNotes } = menu.value
  const mealPlanNoteByDay = latestNoteByDay(
    yield* MealPlanRepo.use((repo) => repo.notes),
  )

  for (const entry of entries) {
    yield* writeEvent(
      MealPlanEntryEvent.set({
        id: MealPlanEntryId.make(generateUuidBytes()),
        day: DateTime.add(startDate, { days: entry.day - 1 }),
        recipeId: entry.recipe.id,
      }),
    )
  }

  for (const note of dayNotes) {
    const day = DateTime.add(startDate, { days: note.day - 1 })
    const existing = mealPlanNoteByDay.get(DateTime.formatIsoDate(day))
    if (existing) {
      if (existing.note === note.note) continue
      yield* writeEvent(
        mealPlanDayNoteUpdate({
          ...existing,
          note: note.note,
          updatedAt: yield* DateTime.now,
        }),
      )
      continue
    }

    yield* writeEvent(
      MealPlanDayNoteEvent.set(
        MealPlanDayNote.fromForm({ day, note: note.note }),
      ),
    )
  }
})
