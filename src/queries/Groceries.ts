import { Command, Query } from "@effect/ui"
import { DateTime, Effect, Schema, Stream } from "effect"
import {
  GroceryAisle,
  GroceryItem,
  GroceryItemId,
  PANTRY_GROCERY_LIST_NAME,
} from "@/domain/GroceryItem"
import { type EventPayload, writeEvent, writeEvents } from "@/EventLog"
import { groceryCurrentList } from "@/Groceries/currentList"
import {
  GroceryAisleOrderEvent,
  GroceryItemEvent,
  groceryItemCompleted,
  IngredientAisleEvent,
} from "@/Groceries/Events"
import {
  aislesStream,
  aliasesStream,
  listNamesStream,
  listStream,
} from "@/Groceries/groceries"
import { autocomplete } from "@/Groceries/Repo"
import {
  deleteGroceryItems,
  groceryItemEdit,
  type writeGroceryItems,
} from "@/Groceries/runtime"
import { generateUuidBytes, uuidString } from "@/lib/Id"
import type { RecipeRepo } from "@/Recipes/Repo"
import { recipesStream } from "@/Recipes/runtime"
import { isAiEnabledChanges } from "@/services/AiHelpers"
import type { SettingsRepo } from "@/Settings/Repo"

/** What the grocery writes need, all in the app's services */
export type GroceryServices = Effect.Services<
  ReturnType<typeof writeGroceryItems>
>

/**
 * A Command body run with the app's services. A write that fails is logged,
 * as the reference app did, and the list shows what was written.
 */
export const groceryWriter = <Args>(
  body: (args: Args) => Effect.Effect<void, unknown, GroceryServices>,
) =>
  Effect.map(
    Effect.context<GroceryServices>(),
    (context) => (args: Args) =>
      body(args).pipe(
        Effect.catchCause(Effect.logWarning),
        Effect.provideContext(context),
      ),
  )

const vibrate = Effect.sync(() => {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(3)
  }
})

export const GroceryAisleGroup = Schema.Struct({
  name: Schema.String,
  items: Schema.Array(GroceryItem),
})
export type GroceryAisleGroup = typeof GroceryAisleGroup.Type

/**
 * The list this device shows, its items grouped by aisle in the list's aisle
 * order, every list's name, and the titles of the recipes its items came
 * from (a deleted recipe's too). Follows the EventLog and the list setting, so a write, a sync or a
 * switch of list shows at once.
 */
export class GroceryList extends Query.StreamService<GroceryList>()(
  "groceries/GroceryList",
  {
    success: Schema.Struct({
      list: Schema.NullOr(Schema.String),
      listNames: Schema.Array(Schema.NullOr(Schema.String)),
      total: Schema.Finite,
      completed: Schema.Finite,
      aisles: Schema.Array(GroceryAisleGroup),
      recipeTitles: Schema.Record(Schema.String, Schema.String),
    }),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<GroceryServices | RecipeRepo>(),
      (context) => () => {
        return groceryCurrentList.changes.pipe(
          Stream.changes,
          Stream.switchMap((list) =>
            listStream(list).pipe(
              Stream.zipLatest(listNamesStream),
              Stream.zipLatest(recipesStream),
              Stream.map(
                ([[{ total, completed, aisles }, listNames], recipes]) => {
                  const recipeTitles: Record<string, string> = {}
                  for (const { items } of aisles) {
                    for (const item of items) {
                      for (const id of item.recipeIds ?? []) {
                        const key = uuidString(id)
                        const recipe = recipes.byId.get(key)
                        if (recipe !== undefined)
                          recipeTitles[key] = recipe.title
                      }
                    }
                  }
                  return {
                    list,
                    listNames,
                    total,
                    completed,
                    aisles,
                    recipeTitles,
                  }
                },
              ),
            ),
          ),
          Stream.orDie,
          Stream.provideContext(context),
        )
      },
    ),
  )
}

/** Names learned from earlier items that contain `query`, for the add field */
export class GroceryNameSuggestions extends Query.StreamService<GroceryNameSuggestions>()(
  "groceries/GroceryNameSuggestions",
  {
    args: { query: Schema.String },
    success: Schema.Array(Schema.String),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<GroceryServices>(),
      (context) =>
        ({ query }) =>
          aislesStream.pipe(
            Stream.zipLatest(aliasesStream),
            Stream.map(([aisles, aliases]) =>
              autocomplete(aisles, aliases, query),
            ),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}

/** Whether an OpenAI key is set, so the AI helpers can run */
export class AiEnabled extends Query.StreamService<AiEnabled>()(
  "groceries/AiEnabled",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<SettingsRepo>(),
      (context) => () =>
        isAiEnabledChanges.pipe(Stream.orDie, Stream.provideContext(context)),
    ),
  )
}

// Writes

/** Checks an item off, or back on */
export class ToggleGroceryItem extends Command.Service<ToggleGroceryItem>()(
  "groceries/ToggleGroceryItem",
  { args: { item: GroceryItem } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ item }: { readonly item: GroceryItem }) =>
      Effect.andThen(
        writeEvent(groceryItemCompleted(item, !item.completed)),
        vibrate,
      ),
    ),
  )
}

export class RemoveGroceryItem extends Command.Service<RemoveGroceryItem>()(
  "groceries/RemoveGroceryItem",
  { args: { id: GroceryItemId } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ id }: { readonly id: GroceryItemId }) =>
      Effect.andThen(deleteGroceryItems([id]), vibrate),
    ),
  )
}

const GroceryItemEdits = Schema.Struct({
  name: Schema.String,
  quantity: Schema.NullOr(Schema.String),
  aisle: Schema.NullOr(GroceryAisle),
})

/** A user's own edit of an item, which teaches its aisle */
export class EditGroceryItem extends Command.Service<EditGroceryItem>()(
  "groceries/EditGroceryItem",
  { args: { previous: GroceryItem, edits: GroceryItemEdits } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        previous,
        edits,
      }: {
        readonly previous: GroceryItem
        readonly edits: typeof GroceryItemEdits.Type
      }) =>
        Effect.flatMap(DateTime.now, (updatedAt) =>
          groceryItemEdit({
            previous,
            item: new GroceryItem({ ...previous, ...edits, updatedAt }),
          }),
        ),
    ),
  )
}

/**
 * Removes the items the page showed, so an item another device added
 * meanwhile survives the clear.
 */
export class ClearGroceryItems extends Command.Service<ClearGroceryItems>()(
  "groceries/ClearGroceryItems",
  { args: { ids: Schema.Array(GroceryItemId) } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ ids }: { readonly ids: ReadonlyArray<GroceryItemId> }) =>
      deleteGroceryItems(ids),
    ),
  )
}

/**
 * Moves the items to `list`: each item's copy, unchecked, and its delete
 * are one batch, so the originals never go without their copies.
 */
export class MoveGroceryItems extends Command.Service<MoveGroceryItems>()(
  "groceries/MoveGroceryItems",
  {
    args: {
      items: Schema.Array(GroceryItem),
      list: Schema.NullOr(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        items,
        list,
      }: {
        readonly items: ReadonlyArray<GroceryItem>
        readonly list: string | null
      }) =>
        Effect.flatMap(DateTime.now, (now) =>
          writeEvents(
            items.flatMap((item): Array<EventPayload> => [
              GroceryItemEvent.set(
                new GroceryItem({
                  ...item,
                  id: GroceryItemId.make(generateUuidBytes()),
                  list,
                  completed: false,
                  createdAt: now,
                  updatedAt: now,
                }),
              ),
              GroceryItemEvent.remove({ id: item.id }),
            ]),
          ),
        ),
    ),
  )
}

/** The list the completed items move to from `list` */
export const moveCompletedTarget = (list: string | null) =>
  list === PANTRY_GROCERY_LIST_NAME ? null : PANTRY_GROCERY_LIST_NAME

/** Shows another list on this device; `null` is the default list */
export class SetGroceryCurrentList extends Command.Service<SetGroceryCurrentList>()(
  "groceries/SetGroceryCurrentList",
  { args: { list: Schema.NullOr(Schema.String) } },
) {
  static readonly layer = this.toLayer(({ list }) =>
    groceryCurrentList.set(list),
  )
}

/** Stores a list's aisle order, `aisles` in their new order */
export class ReorderGroceryAisles extends Command.Service<ReorderGroceryAisles>()(
  "groceries/ReorderGroceryAisles",
  {
    args: {
      list: Schema.NullOr(Schema.String),
      aisles: Schema.Array(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    groceryWriter(
      ({
        list,
        aisles,
      }: {
        readonly list: string | null
        readonly aisles: ReadonlyArray<string>
      }) =>
        Effect.flatMap(DateTime.now, (updatedAt) =>
          writeEvents(
            aisles.map((aisle, sortOrder) =>
              GroceryAisleOrderEvent.set({
                list,
                aisle,
                sortOrder,
                updatedAt,
              }),
            ),
          ),
        ),
    ),
  )
}

/** Forgets a learned name, so the add field stops suggesting it */
export class ForgetGroceryName extends Command.Service<ForgetGroceryName>()(
  "groceries/ForgetGroceryName",
  { args: { name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    groceryWriter(({ name }: { readonly name: string }) =>
      writeEvent(IngredientAisleEvent.remove({ name })),
    ),
  )
}
