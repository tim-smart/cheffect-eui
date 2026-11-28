import { Query } from "@effect/ui"
import { Schema, Stream } from "effect"
import { recipeSelectedSteps } from "../../recipes/services/runtime.ts"

/** The step the recipe's page has selected; the assistant reads it too */
export class RecipeSelectedStep extends Query.StreamService<RecipeSelectedStep>()(
  "recipes/RecipeSelectedStep",
  { args: { id: Schema.String }, success: Schema.Int },
) {
  static readonly layer = this.toLayer(({ id }) =>
    recipeSelectedSteps.changes.pipe(
      Stream.map((steps) => steps.get(id) ?? 0),
      Stream.changes,
    ),
  )
}
