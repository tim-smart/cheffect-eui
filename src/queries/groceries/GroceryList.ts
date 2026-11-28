import { GroceryItem } from "#domain/GroceryItem"
import { uuidString } from "#domain/Id"
import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { groceryCurrentList } from "../../groceries/services/currentList.ts"
import {
  listNamesStream,
  listStream,
} from "../../groceries/services/groceries.ts"
import { GroceryServices } from "../../groceries/services/write.ts"
import type { RecipeRepo } from "../../recipes/services/Repo.ts"
import { recipesStream } from "../../recipes/services/runtime.ts"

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
