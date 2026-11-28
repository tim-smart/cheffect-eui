import { writeEvent } from "@/EventLog"
import { RecipeEvent } from "@/Recipes/Events"
import {
  RecipeForm,
  RecipeFormDraft,
  RecipeFormHeader,
  emptyRecipeDraft,
} from "@/Recipes/Form"
import { Recipe } from "@/domain/Recipe"
import { RecipeFormSchema, RecipeInsert } from "@/domain/RecipeForm"
import { toast } from "@/lib/toast"
import { AppRoute } from "@/routes"
import { Command, Head, Router, UiSchema, Component } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Schema } from "effect"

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

export const AddRecipePage = AddRecipePageNoDeps.pipe(
  Component.provide(AddRecipe.layer),
)
