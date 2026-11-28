import { writeEvent } from "@/EventLog"
import { recipeUpdate } from "@/Recipes/Events"
import {
  NoRecipeFound,
  RecipeForm,
  RecipeFormDraft,
  RecipeFormHeader,
  RecipeFormSkeleton,
  draftFromRecipe,
  recipeFormId,
} from "@/Recipes/Form"
import { Icon } from "@/components/Icon"
import { buttonClass } from "@/components/ui/button"
import { Recipe } from "@/domain/Recipe"
import { RecipeFormSchema, RecipeInsert } from "@/domain/RecipeForm"
import { toast } from "@/lib/toast"
import { GetRecipeForForm } from "@/queries/recipes/GetRecipeForForm"
import { recipeHref } from "@/routes"
import { Command, Head, UiSchema, Component } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { DateTime, Effect, Schema, Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Save } from "lucide"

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
export const EditRecipePageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  SubmittedRecipe: { recipe: Recipe, draft: RecipeFormDraft },
  CompletedSaveRecipe: { saved: Schema.Boolean },
})
export const EditRecipePageNoDeps = Html.component({
  name: "EditRecipePage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({ saved: Schema.Boolean }),
  message: EditRecipePageMessage,
  queries: {
    recipe: {
      query: GetRecipeForForm,
      args: ({ props }) => ({ id: props.id }),
      restore: false,
    },
  },
}).make({
  init: () => ({ saved: false }),
  update: {
    ClickedBack: ($) =>
      $.run(
        LeaveRecipeForm.make({ fallback: recipeHref($.props.id) }).pipe(
          Command.asNoop,
        ),
      ),
    SubmittedRecipe: ($, { recipe, draft }) =>
      $.run(
        SaveRecipe.make({ recipe, draft }).pipe(
          Command.map((saved) =>
            EditRecipePageMessage.CompletedSaveRecipe({ saved }),
          ),
        ),
      ),
    CompletedSaveRecipe: ($, { saved }) =>
      saved
        ? $.evolve({ saved: true }).run(
            LeaveRecipeForm.make({ fallback: recipeHref($.props.id) }).pipe(
              Command.asNoop,
            ),
          )
        : $.model,
  },
  head: () => [Head.title("Edit recipe")],
  view: (h, model) => {
    const saving = h.isRunning(SaveRecipe)
    return AsyncResult.match(h.queries.recipe, {
      onInitial: () => RecipeFormSkeleton(h),
      onFailure: () => NoRecipeFound(h),
      onSuccess: ({ value: recipe }) =>
        recipe === null
          ? NoRecipeFound(h)
          : h.div.class("pb-content").children(
              RecipeFormHeader(h, {
                title: recipe.title,
                onBack: EditRecipePageMessage.ClickedBack(),
                action: h.button
                  .attrs({ type: "submit", form: recipeFormId })
                  .disabled(saving)
                  .class(buttonClass({ variant: "outline", size: "sm" }))
                  .children(Icon(h, Save), "Save"),
              }),
              RecipeForm(h, {
                key: recipe.idString,
                props: {
                  initialDraft: draftFromRecipe(recipe),
                  variant: "edit",
                  saving,
                  saved: model.saved,
                },
                onEmit: {
                  Submitted: ({ draft }) =>
                    EditRecipePageMessage.SubmittedRecipe({ recipe, draft }),
                },
              }),
            ),
    })
  },
})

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

export const EditRecipePage = EditRecipePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetRecipeForForm.layer, SaveRecipe.layer)),
)
