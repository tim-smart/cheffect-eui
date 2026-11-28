import { Command, Query } from "@effect/ui"
import { DateTime, Effect, Option, Schema, Stream } from "effect"
import { Recipe } from "@/domain/Recipe"
import { RecipeFormSchema, RecipeInsert } from "@/domain/RecipeForm"
import { writeEvent } from "@/EventLog"
import { toast } from "@/lib/toast"
import { RecipeEvent, recipeUpdate } from "@/Recipes/Events"
import { RecipeFormDraft } from "@/Recipes/Form"
import { findRecipe, type RecipeRepo } from "@/Recipes/Repo"
import { recipesStream } from "@/Recipes/runtime"

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>

// The draft has been checked by the form, so a failure here is a bug
const decodeDraft = (draft: RecipeFormDraft): Recipe =>
  Schema.decodeSync(RecipeInsert)(
    Schema.decodeUnknownSync(RecipeFormSchema)(draft),
  )

const reportFailure = <A>(effect: Effect.Effect<A, unknown>) =>
  effect.pipe(
    Effect.tapCause(Effect.logError),
    Effect.catchCause(() =>
      Effect.sync(() => {
        toast.error("Couldn't save the recipe")
        return null
      }),
    ),
  )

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

/** Saves a new recipe; succeeds with its id, or `null` when it failed */
export class AddRecipe extends Command.Service<AddRecipe>()(
  "recipes/AddRecipe",
  {
    args: { draft: RecipeFormDraft },
    success: Schema.NullOr(Schema.String),
    mode: "queue",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ draft }) =>
          Effect.gen(function* () {
            const recipe = decodeDraft(draft)
            yield* writeEvent(RecipeEvent.set(recipe))
            return recipe.idString
          }).pipe(Effect.provideContext(context), reportFailure),
    ),
  )
}

/** Saves an edit to a recipe; succeeds with whether it was saved */
export class SaveRecipe extends Command.Service<SaveRecipe>()(
  "recipes/SaveRecipe",
  {
    args: { recipe: Recipe, draft: RecipeFormDraft },
    success: Schema.Boolean,
    mode: "queue",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ recipe, draft }) =>
          Effect.gen(function* () {
            const formRecipe = decodeDraft(draft)
            yield* writeEvent(
              recipeUpdate(
                Recipe.update.make({
                  ...formRecipe,
                  id: recipe.id,
                  ingredientScale: recipe.ingredientScale,
                  updatedAt: yield* DateTime.now,
                }),
              ),
            )
            return true
          }).pipe(
            Effect.provideContext(context),
            reportFailure,
            Effect.map((saved) => saved === true),
          ),
    ),
  )
}

/**
 * Leaves the form: back where the user came from, or to the recipe when the
 * form was opened directly. The edit is persisted first, since going back
 * can leave the document.
 */
export const LeaveRecipeForm = Command.make(
  "recipes/LeaveRecipeForm",
  { args: { fallback: Schema.String } },
  ({ fallback }) =>
    Effect.sync(() => {
      if (window.history.length > 1) window.history.back()
      else window.location.assign(fallback)
    }),
)
