import { Recipe, SortByValue } from "#domain/Recipe"
import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { RecipeRepo, searchRecipes } from "../../recipes/services/Repo.ts"
import {
  recipeSortBySetting,
  recipesStream,
} from "../../recipes/services/runtime.ts"

/**
 * The saved recipes matching `query`, in the order the user picked, which is
 * kept on this device. Follows the EventLog, so a write or a sync shows at
 * once.
 */
export class SearchRecipes extends Query.StreamService<SearchRecipes>()(
  "recipes/SearchRecipes",
  {
    args: { query: Schema.String },
    success: Schema.Struct({
      sortBy: SortByValue,
      recipes: Schema.Array(Recipe),
    }),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<RecipeRepo>(),
      (context) =>
        ({ query }) =>
          recipesStream.pipe(
            Stream.zipLatest(recipeSortBySetting.changes),
            Stream.map(([recipes, sortBy]) => ({
              sortBy,
              recipes: searchRecipes(recipes, { query, sortBy }),
            })),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}
