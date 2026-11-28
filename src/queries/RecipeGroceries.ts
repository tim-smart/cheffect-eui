import { Command, Query } from "@effect/ui"
import { Effect, HashSet, Option, Schema, Stream } from "effect"
import { PANTRY_GROCERY_LIST_NAME } from "@/domain/GroceryItem"
import { Recipe } from "@/domain/Recipe"
import { groceryCandidates, selectedGroceryItems } from "@/Groceries/candidates"
import { inPantryStream, listNamesStream } from "@/Groceries/groceries"
import { addToGroceries } from "@/Groceries/runtime"
import { checkedIngredients } from "@/Recipes/runtime"

type AddServices = Effect.Services<ReturnType<typeof addToGroceries>>
type PantryServices = Stream.Services<typeof inPantryStream>

/** The lists recipe ingredients can go on: every list but the pantry, with
 * `null` for the default one */
export class GroceryAddLists extends Query.StreamService<GroceryAddLists>()(
  "groceries/GroceryAddLists",
  { success: Schema.Array(Schema.NullOr(Schema.String)) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Stream.Services<typeof listNamesStream>>(),
      (context) => () =>
        listNamesStream.pipe(
          Stream.map((names) =>
            names.filter((name) => name !== PANTRY_GROCERY_LIST_NAME),
          ),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}

export const GroceryCandidateRow = Schema.Struct({
  key: Schema.String,
  quantity: Schema.NullOr(Schema.String),
  name: Schema.String,
  reason: Schema.NullOr(Schema.Literals(["pantry", "ticked"])),
})
export type GroceryCandidateRow = typeof GroceryCandidateRow.Type

export const GroceryCandidateSection = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  candidates: Schema.Array(GroceryCandidateRow),
})
export type GroceryCandidateSection = typeof GroceryCandidateSection.Type

const ticked = (recipe: Recipe) =>
  checkedIngredients.get().get(recipe.idString) ?? HashSet.empty<string>()

const currentGroups = (recipes: ReadonlyArray<Recipe>) =>
  inPantryStream.pipe(
    Stream.runHead,
    Effect.map((inPantry) =>
      groceryCandidates(recipes, {
        inPantry: Option.getOrElse(inPantry, () => () => false),
        ticked,
      }),
    ),
    Effect.orDie,
  )

/** What the recipes would add, worked out with the pantry and the ticked
 * ingredients as they are now */
export class LoadGroceryCandidates extends Command.Service<LoadGroceryCandidates>()(
  "groceries/LoadGroceryCandidates",
  {
    args: { recipes: Schema.Array(Recipe) },
    success: Schema.Array(GroceryCandidateSection),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<PantryServices>(),
      (context) =>
        ({ recipes }) =>
          currentGroups(recipes).pipe(
            Effect.map((groups) =>
              groups.map((group) => ({
                key: group.key,
                title: group.recipe.title,
                candidates: group.candidates.map(
                  ({ key, ingredient, reason }) => ({
                    key,
                    quantity: ingredient.quantityWithUnit,
                    name: ingredient.name,
                    reason,
                  }),
                ),
              })),
            ),
            Effect.provideContext(context),
          ),
    ),
  )
}

/** Adds the picked ingredients to `list`, merged into what's there, then
 * waits three seconds so the button can show it worked */
export class AddRecipeIngredientsToGroceries extends Command.Service<AddRecipeIngredientsToGroceries>()(
  "groceries/AddRecipeIngredientsToGroceries",
  {
    args: {
      recipes: Schema.Array(Recipe),
      keys: Schema.Array(Schema.String),
      list: Schema.NullOr(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<PantryServices | AddServices>(),
      (context) =>
        ({ recipes, keys, list }) =>
          currentGroups(recipes).pipe(
            Effect.flatMap((groups) =>
              addToGroceries(selectedGroceryItems(groups, new Set(keys), list)),
            ),
            Effect.ignore({ log: true }),
            // The button shows its tick until this returns
            Effect.andThen(Effect.sleep("3 seconds")),
            Effect.provideContext(context),
          ),
    ),
  )
}
