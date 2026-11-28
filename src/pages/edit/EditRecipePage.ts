import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { Recipe } from "#domain/Recipe"
import { GetRecipeForForm } from "#queries/recipes/GetRecipeForForm"
import { Command, Component, Head, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { DateTime, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Save } from "lucide"
import { writeEvent } from "../../database/services/EventLog.ts"
import {
  NoRecipeFound,
  RecipeForm,
  RecipeFormDraft,
  RecipeFormHeader,
  RecipeFormSkeleton,
  decodeDraft,
  draftFromRecipe,
  leaveRecipeForm,
  recipeFormId,
  reportSaveFailure,
} from "../../recipes/components/Form.ts"
import { recipeUpdate } from "../../recipes/services/Events.ts"
import { recipeHref } from "../../routes.ts"

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>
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
            reportSaveFailure,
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
        LeaveEditRecipe.make({ fallback: recipeHref($.props.id) }).pipe(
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
            LeaveEditRecipe.make({ fallback: recipeHref($.props.id) }).pipe(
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

/** Leaves the form, with `leaveRecipeForm` */
export const LeaveEditRecipe = Command.make(
  "recipes/LeaveEditRecipe",
  { args: { fallback: Schema.String } },
  ({ fallback }) => leaveRecipeForm(fallback),
)

export const EditRecipePage = EditRecipePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetRecipeForForm.layer, SaveRecipe.layer)),
)
