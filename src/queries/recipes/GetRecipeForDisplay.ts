import { Recipe } from "#domain/Recipe"
import { Query } from "@effect/ui"
import { Effect, HashSet, Option, Schema, Stream } from "effect"
import {
  recipeForDisplayStream,
  showOriginalRecipes,
} from "../../recipes/services/runtime.ts"

const withContext = <R>() => Effect.context<R>()
export const RecipeForDisplay = Schema.Struct({
  /** The recipe as the page shows it: with the AI's edit, unless the user
   * asked for the original */
  resolved: Recipe,
  /** Whether the AI has an edit waiting */
  isModified: Schema.Boolean,
  /** Whether the user asked for the original while there's an edit */
  showOriginal: Schema.Boolean,
})
export type RecipeForDisplay = typeof RecipeForDisplay.Type
/** One recipe as its page shows it, or `null` when it's missing or deleted */
export class GetRecipeForDisplay extends Query.StreamService<GetRecipeForDisplay>()(
  "recipes/GetRecipeForDisplay",
  { args: { id: Schema.String }, success: Schema.NullOr(RecipeForDisplay) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Stream.Services<ReturnType<typeof recipeForDisplayStream>>>(),
      (context) =>
        ({ id }) =>
          recipeForDisplayStream(id).pipe(
            Stream.zipLatest(showOriginalRecipes.changes),
            Stream.map(([found, originals]) =>
              Option.match(found, {
                onNone: () => null,
                onSome: ({ original, resolved, isModified }) =>
                  original.deletedAt !== null
                    ? null
                    : {
                        resolved,
                        isModified,
                        showOriginal: isModified && HashSet.has(originals, id),
                      },
              }),
            ),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}
