import * as Effect from "effect/Effect"
import type { MealPlanDayNote } from "@/domain/MealPlanDayNote"
import { writeEvent } from "@/EventLog"
import { uuidString } from "@/lib/Id"
import { MealPlanRepo, type PlannedEntry } from "@/MealPlan/Repo"
import { MealPlanEntryEvent, MealPlanDayNoteEvent } from "@/MealPlan/Events"

// Writes entries and notes as new `set` entries. A `set` replaces the whole
// row, so ones that already exist here are skipped rather than reverted to the
// file's text, and importing the same file twice changes nothing. A device
// that has not synced the original row can still write it again.
export const importMealPlan = Effect.fnUntraced(function* ({
  entries,
  notes,
}: {
  readonly entries: ReadonlyArray<PlannedEntry>
  readonly notes: ReadonlyArray<MealPlanDayNote>
}) {
  const existingEntries = new Set(
    (yield* MealPlanRepo.use((repo) => repo.entries)).map((entry) =>
      uuidString(entry.id),
    ),
  )
  const existing = new Set(
    (yield* MealPlanRepo.use((repo) => repo.notes)).map(
      (note) => note.idString,
    ),
  )
  for (const entry of entries) {
    if (existingEntries.has(uuidString(entry.id))) continue
    yield* writeEvent(MealPlanEntryEvent.set(entry))
  }
  for (const note of notes) {
    if (existing.has(note.idString)) continue
    yield* writeEvent(MealPlanDayNoteEvent.set(note))
  }
})
