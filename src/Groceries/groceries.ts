/**
 * The grocery list's reads, as Streams that follow the EventLog, and the
 * writes the page runs that aren't in `runtime.ts`.
 */
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { GroceryAisle, GroceryItem } from "@/domain/GroceryItem"
import { compareText } from "@/lib/text"
import { AiHelpers, aiHelpersLayer } from "@/services/AiHelpers"
import { groceryCurrentList } from "@/Groceries/currentList"
import {
  aisleOrder,
  autocomplete,
  GroceryRepo,
  learnedAisle,
  listItems,
  inPantry,
  listNames,
} from "@/Groceries/Repo"
import { IngredientAliasEvent } from "@/Groceries/Events"
import { type GroceryItemWrite, writeGroceryItems } from "@/Groceries/runtime"
import { tidyList } from "@/Groceries/tidy"

// Reads

export const itemsStream = GroceryRepo.useSync((_) => _.itemsStream).pipe(
  Stream.unwrap,
)
export const aislesStream = GroceryRepo.useSync((_) => _.aislesStream).pipe(
  Stream.unwrap,
)
export const aliasesStream = GroceryRepo.useSync((_) => _.aliasesStream).pipe(
  Stream.unwrap,
)
export const aisleOrdersStream = GroceryRepo.useSync(
  (_) => _.aisleOrdersStream,
).pipe(Stream.unwrap)

export const listNamesStream = itemsStream.pipe(Stream.map(listNames))

export const inPantryStream = itemsStream.pipe(
  Stream.zipLatest(aliasesStream),
  Stream.map(([items, aliases]) => inPantry(items, aliases)),
)

const fallbackAisleOrder = [...GroceryAisle.literals, "Other"]

export interface GroceryAisleGroup {
  readonly name: string
  readonly items: ReadonlyArray<GroceryItem>
}

/** The list's items grouped by aisle, in the list's aisle order. Items
 * without an aisle go under "Other", after the named aisles unless the list
 * has moved it. */
export const groupByAisle = (
  items: ReadonlyArray<GroceryItem>,
  orderMap: ReadonlyMap<string, number>,
) => {
  const getOrder = (name: string) => {
    const stored = orderMap.get(name)
    if (stored !== undefined) return stored
    const index = fallbackAisleOrder.indexOf(name)
    return index === -1 ? 1000 : index
  }
  const byAisle = new Map<string, Array<GroceryItem>>()
  let completed = 0
  for (const item of items) {
    if (item.completed) completed++
    const aisle = item.aisle ?? "Other"
    const existing = byAisle.get(aisle)
    if (existing) existing.push(item)
    else byAisle.set(aisle, [item])
  }
  const aisles: Array<GroceryAisleGroup> = Array.from(
    byAisle,
    ([name, items]) => ({ name, items }),
  )
  aisles.sort(
    ({ name: a }, { name: b }) =>
      getOrder(a) - getOrder(b) || compareText(a, b),
  )
  return { total: items.length, completed, aisles }
}

/** A list's items, grouped by aisle */
export const listStream = (list: string | null) =>
  itemsStream.pipe(
    Stream.zipLatest(aisleOrdersStream),
    Stream.map(([items, orders]) =>
      groupByAisle(listItems(items, list), aisleOrder(orders, list)),
    ),
  )

/** Name suggestions for the item name field, from the learned names */
export const nameSuggestions = (query: string) =>
  Effect.gen(function* () {
    const repo = yield* GroceryRepo
    return autocomplete(yield* repo.aisles, yield* repo.aliases, query)
  })

// Writes

// The deterministic pass runs first and is written straight away, whatever
// the AI does after, so the model gets names already resolved and fewer
// items without an aisle. The AI's
// renames and merges then teach the alias table, so the next add of the same
// name is cleaned up without it.
export const beautifyGroceries = Effect.fnUntraced(function* () {
  const repo = yield* GroceryRepo
  const listItems = yield* repo.list(groceryCurrentList.current())
  const currentItems = listItems.filter((item) => !item.completed)
  yield* Effect.log("Beautifying groceries...", currentItems)
  if (currentItems.length === 0) return
  const aisles = yield* repo.aisles
  const tidied = tidyList({
    items: currentItems,
    aisles,
    aliases: yield* repo.aliases,
    now: yield* DateTime.now,
  })
  yield* writeGroceryItems(tidied.writes)
  const ai = yield* AiHelpers
  const { removed, updated, lessons } = yield* ai.beautifyGroceries(
    tidied.items,
  )
  // Every change is collected first and written as one batch, so a long
  // list is one write rather than a few per item.
  const writes: Array<GroceryItemWrite> = removed.map((item) => ({
    op: "remove",
    id: item.id,
  }))
  for (const { previous, item } of updated) {
    const renamed = item.name !== previous.name
    const aisle = renamed ? learnedAisle(aisles, item.name) : Option.none()
    writes.push({
      op: "change",
      previous,
      item: Option.isSome(aisle)
        ? new GroceryItem({ ...item, aisle: aisle.value })
        : item,
    })
  }
  yield* writeGroceryItems(
    writes,
    lessons.map(({ name, canonical }) =>
      IngredientAliasEvent.set({ name, source: "ai", canonical }),
    ),
  )
}, Effect.provide(aiHelpersLayer))
