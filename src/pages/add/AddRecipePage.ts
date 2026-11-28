import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Schema } from "effect"
import { writeEvent } from "../../database/services/EventLog.ts"
import {
  RecipeForm,
  RecipeFormDraft,
  RecipeFormHeader,
  decodeDraft,
  emptyRecipeDraft,
  leaveRecipeForm,
  reportSaveFailure,
} from "../../recipes/components/Form.ts"
import { RecipeEvent } from "../../recipes/services/Events.ts"
import { AppRoute } from "../../routes.ts"

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>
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
          }).pipe(Effect.provideContext(context), reportSaveFailure),
    ),
  )
}
/** Leaves the form, with `leaveRecipeForm` */
export const LeaveAddRecipe = Command.make(
  "recipes/LeaveAddRecipe",
  { args: { fallback: Schema.String } },
  ({ fallback }) => leaveRecipeForm(fallback),
)
export const AddRecipePageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  SubmittedRecipe: { draft: RecipeFormDraft },
  CompletedAddRecipe: { id: Schema.NullOr(Schema.String) },
})
export const AddRecipePageNoDeps = Html.component({
  name: "AddRecipePage",
  model: Schema.Struct({ saved: Schema.Boolean }),
  message: AddRecipePageMessage,
}).make({
  init: () => ({ saved: false }),
  update: {
    ClickedBack: ($) =>
      $.run(LeaveAddRecipe.make({ fallback: "/" }).pipe(Command.asNoop)),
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

export const AddRecipePage = AddRecipePageNoDeps.pipe(
  Component.provide(AddRecipe.layer),
)
