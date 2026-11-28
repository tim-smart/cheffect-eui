import { Recipe } from "#domain/Recipe"
import { Query } from "@effect/ui"
import { Effect, Option, Schema, Stream } from "effect"
import { findRecipe, type RecipeRepo } from "../../recipes/services/Repo.ts"
import { recipesStream } from "../../recipes/services/runtime.ts"

/** A live recipe to edit, or `null` when it's missing or deleted */
export class GetRecipeForForm extends Query.StreamService<GetRecipeForForm>()(
  "recipes/GetRecipeForForm",
  { args: { id: Schema.String }, success: Schema.NullOr(Recipe) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<RecipeRepo>(),
      (context) =>
        ({ id }) =>
          recipesStream.pipe(
            Stream.map((recipes) =>
              findRecipe(recipes, id).pipe(
                Option.filter((recipe) => recipe.deletedAt === null),
                Option.getOrNull,
              ),
            ),
            Stream.changes,
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}
