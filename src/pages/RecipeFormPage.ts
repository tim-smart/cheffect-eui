import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Save } from "lucide"
import { Icon } from "@/components/Icon"
import { buttonClass } from "@/components/ui/button"
import { Recipe } from "@/domain/Recipe"
import {
  AddRecipe,
  GetRecipeForForm,
  LeaveRecipeForm,
  SaveRecipe,
} from "@/queries/RecipeForm"
import {
  NoRecipeFound,
  RecipeForm,
  RecipeFormDraft,
  RecipeFormHeader,
  RecipeFormSkeleton,
  draftFromRecipe,
  emptyRecipeDraft,
  recipeFormId,
} from "@/Recipes/Form"
import { AppRoute, recipeHref } from "@/routes"

// -----------------------------------------------------------------------------
// /add
// -----------------------------------------------------------------------------

const AddRecipePageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  SubmittedRecipe: { draft: RecipeFormDraft },
  CompletedAddRecipe: { id: Schema.NullOr(Schema.String) },
})

const AddRecipePage = Html.component({
  name: "AddRecipePage",
  model: Schema.Struct({ saved: Schema.Boolean }),
  message: AddRecipePageMessage,
}).make({
  init: () => ({ saved: false }),
  update: {
    ClickedBack: ($) =>
      $.run(LeaveRecipeForm.make({ fallback: "/" }).pipe(Command.asNoop)),
    SubmittedRecipe: ($, { draft }) =>
      $.run(
        AddRecipe.make({ draft }).pipe(
          Command.map((id) => AddRecipePageMessage.CompletedAddRecipe({ id })),
        ),
      ),
    CompletedAddRecipe: ($, { id }) =>
      id === null
        ? $.model
        : $.evolve({ saved: true }).run(
            Router.push(AppRoute, AppRoute.Recipe({ params: { id } })).pipe(
              Command.asNoop,
            ),
          ),
  },
  head: () => [Head.title("New recipe")],
  view: (h, model) =>
    h.div.class("pb-content").children(
      RecipeFormHeader(h, {
        title: "New recipe",
        onBack: AddRecipePageMessage.ClickedBack(),
      }),
      RecipeForm(h, {
        key: "form",
        props: {
          initialDraft: emptyRecipeDraft,
          variant: "add",
          saving: h.isRunning(AddRecipe),
          saved: model.saved,
        },
        onEmit: {
          Submitted: ({ draft }) =>
            AddRecipePageMessage.SubmittedRecipe({ draft }),
        },
      }),
    ),
})

// -----------------------------------------------------------------------------
// /edit/:id
// -----------------------------------------------------------------------------

const EditRecipePageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  SubmittedRecipe: { recipe: Recipe, draft: RecipeFormDraft },
  CompletedSaveRecipe: { saved: Schema.Boolean },
})

const EditRecipePage = Html.component({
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

// -----------------------------------------------------------------------------
// The page
// -----------------------------------------------------------------------------

/** `/add` without an id, `/edit/:id` with one */
export const RecipeFormPageNoDeps = Html.component({
  name: "RecipeFormPage",
  props: Schema.Struct({ id: Schema.UndefinedOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.props.id === undefined
      ? AddRecipePage(h, { key: "add" })
      : EditRecipePage(h, { key: h.props.id, props: { id: h.props.id } }),
})

export const RecipeFormPage = RecipeFormPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetRecipeForForm.layer, AddRecipe.layer, SaveRecipe.layer),
  ),
)
