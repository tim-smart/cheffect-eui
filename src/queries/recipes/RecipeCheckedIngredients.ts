import { Query } from "@effect/ui"
import { HashSet, Schema, Stream } from "effect"
import { checkedIngredients } from "../../recipes/services/runtime.ts"

/** The ingredient ids ticked off on a recipe's page */
export class RecipeCheckedIngredients extends Query.StreamService<RecipeCheckedIngredients>()(
  "recipes/RecipeCheckedIngredients",
  { args: { id: Schema.String }, success: Schema.Array(Schema.String) },
) {
  static readonly layer = this.toLayer(({ id }) =>
    checkedIngredients.changes.pipe(
      Stream.map((byRecipe) =>
        Array.from(byRecipe.get(id) ?? HashSet.empty<string>()),
      ),
    ),
  )
}
