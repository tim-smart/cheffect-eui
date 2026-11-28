import {
  type GroceryAisle,
  GroceryItem,
  type GroceryItemId,
  normalizeIngredientName,
} from "#domain/GroceryItem"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  type EventPayload,
  writeEvents,
} from "../../database/services/EventLog.ts"
import * as Cell from "../../lib/Cell.ts"
import {
  groceryItemChange,
  GroceryItemEvent,
  IngredientAisleEvent,
  IngredientAliasEvent,
} from "./Events.ts"
import { GroceryRepo, learnedAisle } from "./Repo.ts"
import { planGroceryAdds } from "./tidy.ts"

// Writes
//
// Handlers never touch the aisle table on an item write, so the
// writer teaches it. An item with an aisle sets that aisle for its name when
// the name has none yet, or always on a user's own edit. A rename with an
// aisle also removes the previous name's aisle. These are separate events,
// which is fine for a learned hint.

interface ItemWriteOptions {
  readonly previousName?: string | undefined
  readonly userInitiated?: boolean | undefined
}

// What an item write teaches: the aisle to set for its name, and the
// previous name whose aisle goes.
interface AisleLesson {
  readonly name: string
  readonly aisle: GroceryAisle | null
}

const aisleLessons = (
  item: GroceryItem,
  options: ItemWriteOptions,
  hasAisle: (name: string) => boolean,
): Array<AisleLesson> => {
  if (item.aisle === null) return []
  const lessons: Array<AisleLesson> = []
  const name = normalizeIngredientName(item.name)
  if (options.userInitiated || !hasAisle(name)) {
    lessons.push({ name, aisle: item.aisle })
  }
  if (options.previousName === undefined) return lessons
  const previousName = normalizeIngredientName(options.previousName)
  if (previousName !== name) {
    lessons.push({ name: previousName, aisle: null })
  }
  return lessons
}

const aisleEvent = ({ name, aisle }: AisleLesson): EventPayload =>
  aisle === null
    ? IngredientAisleEvent.remove({ name })
    : IngredientAisleEvent.set({ name, aisle })

// Batches
//
// Every item write is a batch, with one `writeEvents`, so a writer changing
// many items writes them, and what they teach, together. The aisles are read
// once, so the batch keeps track of the names its own aisle events set or
// removed.

// A change writes only the fields that differ from `previous`, the item as
// the writer read it, so it leaves what another device changed meanwhile.
// A user's own change always teaches the item's aisle.
export type GroceryItemWrite =
  | {
      readonly op: "add"
      readonly item: GroceryItem
      readonly guessedAisle?: boolean | undefined
    }
  | {
      readonly op: "change"
      readonly previous: GroceryItem
      readonly item: GroceryItem
      readonly guessedAisle?: boolean | undefined
      readonly userInitiated?: boolean | undefined
    }
  | { readonly op: "remove"; readonly id: GroceryItemId }

// `also` goes in the same batch, after the item writes.
export const writeGroceryItems = Effect.fnUntraced(function* (
  writes: ReadonlyArray<GroceryItemWrite>,
  also: ReadonlyArray<EventPayload> = [],
) {
  if (writes.length === 0 && also.length === 0) return
  const aisles = yield* GroceryRepo.use((repo) => repo.aisles)
  const taught = new Map<string, boolean>()
  const hasAisle = (name: string) =>
    taught.get(name) ?? Option.isSome(learnedAisle(aisles, name))
  const events: Array<EventPayload> = []
  for (const write of writes) {
    if (write.op === "remove") {
      events.push(GroceryItemEvent.remove({ id: write.id }))
      continue
    }
    events.push(
      write.op === "add"
        ? GroceryItemEvent.set(write.item)
        : groceryItemChange(write.previous, write.item),
    )
    // A guessed aisle teaches nothing, and nor does a change that leaves the
    // name and aisle alone, unless it's the user's.
    if (
      write.guessedAisle ||
      (write.op === "change" &&
        !write.userInitiated &&
        write.item.name === write.previous.name &&
        write.item.aisle === write.previous.aisle)
    ) {
      continue
    }
    const options: ItemWriteOptions =
      write.op === "change"
        ? {
            previousName: write.previous.name,
            userInitiated: write.userInitiated,
          }
        : {}
    for (const lesson of aisleLessons(write.item, options, hasAisle)) {
      taught.set(lesson.name, lesson.aisle !== null)
      events.push(aisleEvent(lesson))
    }
  }
  yield* writeEvents([...events, ...also])
})

// Adds the items, merging each into the item already on its list under the
// same name where the quantities add up, and guessing the aisle of the rest.
// Returns the writes.
export const addGroceryItems = Effect.fnUntraced(function* (
  items: ReadonlyArray<GroceryItem>,
) {
  const repo = yield* GroceryRepo
  const writes = planGroceryAdds({
    existing: yield* repo.items,
    aisles: yield* repo.aisles,
    aliases: yield* repo.aliases,
    incoming: items,
    now: yield* DateTime.now,
  })
  yield* writeGroceryItems(writes)
  return writes
})

export const deleteGroceryItems = (ids: ReadonlyArray<GroceryItemId>) =>
  writeGroceryItems(ids.map((id) => ({ op: "remove", id }) as const))

// Mutations

/** The item the last typed-in add merged into, so its row can show where the
 * add went. `key` tells two merges into the same item apart. */
export const groceryMergedItem = Cell.of<{
  readonly id: string
  readonly key: number
} | null>(null)

let mergeKey = 0

// A typed-in item. Merged into the item already on its list under the same
// name when the quantities add up, otherwise added with a guessed aisle when
// it has none.
export const groceryItemAdd = Effect.fnUntraced(function* (item: GroceryItem) {
  const writes = yield* addGroceryItems([item])
  const merged = writes.find((write) => write.op === "change")
  if (merged !== undefined) {
    groceryMergedItem.set({ id: merged.item.idString, key: ++mergeKey })
  }
})

// A user's own edit, which always teaches the item's aisle. A rename pins
// the new name, so no alias redirects it: renaming an item back from an AI
// rename sticks. It teaches no alias from the old name, since a user's rename
// is as often a substitution ("milk" to "oat milk") as a correction.
export const groceryItemEdit = ({
  previous,
  item,
}: {
  readonly previous: GroceryItem
  readonly item: GroceryItem
}) =>
  writeGroceryItems(
    [{ op: "change", previous, item, userInitiated: true }],
    previous.nameNormalized === item.nameNormalized
      ? []
      : [
          IngredientAliasEvent.set({
            name: item.name,
            source: "user",
            canonical: null,
          }),
        ],
  )

// Adds the items picked from recipes to their list, merged into what's
// already there and with a guessed aisle, as one batch.
export const addToGroceries = (items: ReadonlyArray<GroceryItem>) =>
  Effect.asVoid(addGroceryItems(items))
