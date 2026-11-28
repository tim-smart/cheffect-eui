import { Command, Query } from "@effect/ui"
import {
  Context,
  DateTime,
  Effect,
  HashSet,
  Option,
  Schema,
  Stream,
} from "effect"
import { Rating } from "@/domain/Rating"
import { Recipe, RecipeIdFromString } from "@/domain/Recipe"
import { writeEvent } from "@/EventLog"
import {
  convertIngredients,
  discardModifiedRecipe,
  newModifiedRecipe,
  saveModifiedRecipe,
} from "@/Recipes/actions"
import {
  recipeDeleted,
  recipeIngredientScale,
  recipeRated,
} from "@/Recipes/Events"
import { exportRecipeAsHtml, exportRecipeAsYaml } from "@/Recipes/export"
import {
  checkedIngredients,
  recipeForDisplayStream,
  recipeSelectedSteps,
  showOriginalRecipes,
} from "@/Recipes/runtime"
import { isAiEnabledChanges } from "@/services/AiHelpers"
import { aiCountry } from "@/Settings"

const decodeRecipeId = Schema.decodeSync(RecipeIdFromString)

/** Runs an app write with the services captured when the Layer was built.
 * A failure is logged: the EventLog's errors are storage faults the page
 * can't recover from. */
const silentWrite =
  <Args, R>(f: (args: Args) => Effect.Effect<unknown, unknown, R>) =>
  (context: Context.Context<R>) =>
  (args: Args) =>
    f(args).pipe(
      Effect.provideContext(context),
      Effect.asVoid,
      Effect.catchCause(Effect.logWarning),
    )

const withContext = <R>() => Effect.context<R>()

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>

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

export class ToggleRecipeIngredient extends Command.Service<ToggleRecipeIngredient>()(
  "recipes/ToggleRecipeIngredient",
  { args: { id: Schema.String, ingredientId: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id, ingredientId }) =>
    Effect.sync(() =>
      checkedIngredients.update((byRecipe) => {
        const current = byRecipe.get(id) ?? HashSet.empty<string>()
        const next = new Map(byRecipe)
        next.set(
          id,
          HashSet.has(current, ingredientId)
            ? HashSet.remove(current, ingredientId)
            : HashSet.add(current, ingredientId),
        )
        return next
      }),
    ),
  )
}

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

export class SelectRecipeStep extends Command.Service<SelectRecipeStep>()(
  "recipes/SelectRecipeStep",
  { args: { id: Schema.String, step: Schema.Int } },
) {
  static readonly layer = this.toLayer(({ id, step }) =>
    Effect.sync(() =>
      recipeSelectedSteps.update((steps) => new Map(steps).set(id, step)),
    ),
  )
}

/** Whether the ingredients can be converted: the AI is set up and a country
 * is chosen in Settings */
export class CanConvertIngredients extends Query.StreamService<CanConvertIngredients>()(
  "recipes/CanConvertIngredients",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Stream.Services<typeof isAiEnabledChanges>
        | Stream.Services<typeof aiCountry.changes>
      >(),
      (context) => () =>
        isAiEnabledChanges.pipe(
          Stream.zipLatest(aiCountry.changes),
          Stream.map(([enabled, country]) => enabled && Option.isSome(country)),
          Stream.changes,
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}

/** Asks the AI to convert the ingredients; the result is kept as its edit */
export class ConvertIngredients extends Command.Service<ConvertIngredients>()(
  "recipes/ConvertIngredients",
  { args: { recipe: Recipe } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof convertIngredients>>>(),
      silentWrite(({ recipe }: { readonly recipe: Recipe }) =>
        convertIngredients(recipe),
      ),
    ),
  )
}

export class ToggleShowOriginalRecipe extends Command.Service<ToggleShowOriginalRecipe>()(
  "recipes/ToggleShowOriginalRecipe",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id }) =>
    Effect.sync(() =>
      showOriginalRecipes.update((originals) =>
        HashSet.has(originals, id)
          ? HashSet.remove(originals, id)
          : HashSet.add(originals, id),
      ),
    ),
  )
}

/** Saves, saves as a new recipe, or discards the AI's edit */
export class ResolveModifiedRecipe extends Command.Service<ResolveModifiedRecipe>()(
  "recipes/ResolveModifiedRecipe",
  {
    args: {
      id: Schema.String,
      resolution: Schema.Literals(["save", "saveAsNew", "discard"]),
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Effect.Services<ReturnType<typeof saveModifiedRecipe>>
        | Effect.Services<ReturnType<typeof newModifiedRecipe>>
        | Effect.Services<ReturnType<typeof discardModifiedRecipe>>
      >(),
      silentWrite(
        ({
          id,
          resolution,
        }: {
          readonly id: string
          readonly resolution: "save" | "saveAsNew" | "discard"
        }) =>
          resolution === "save"
            ? saveModifiedRecipe(id)
            : resolution === "saveAsNew"
              ? newModifiedRecipe(id)
              : discardModifiedRecipe(id),
      ),
    ),
  )
}

/** Scales the ingredients, kept with the recipe */
export class ScaleRecipe extends Command.Service<ScaleRecipe>()(
  "recipes/ScaleRecipe",
  { args: { id: Schema.String, scale: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      silentWrite(
        Effect.fnUntraced(function* ({
          id,
          scale,
        }: {
          readonly id: string
          readonly scale: number
        }) {
          yield* writeEvent(
            recipeIngredientScale(
              decodeRecipeId(id),
              scale,
              yield* DateTime.now,
            ),
          )
        }),
      ),
    ),
  )
}

/** Rates the recipe, or clears its rating with `null` */
export class RateRecipe extends Command.Service<RateRecipe>()(
  "recipes/RateRecipe",
  { args: { id: Schema.String, rating: Schema.NullOr(Schema.Int) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      silentWrite(
        Effect.fnUntraced(function* ({
          id,
          rating,
        }: {
          readonly id: string
          readonly rating: number | null
        }) {
          yield* writeEvent(
            recipeRated(
              decodeRecipeId(id),
              rating === null ? null : Rating.make(rating),
              yield* DateTime.now,
            ),
          )
        }),
      ),
    ),
  )
}

/** Asks before removing the recipe, with the browser's confirm as the
 * reference did, then marks it deleted. Succeeds with whether it was. */
export class RemoveRecipe extends Command.Service<RemoveRecipe>()(
  "recipes/RemoveRecipe",
  { args: { id: Schema.String }, success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      (context) =>
        ({ id }) =>
          Effect.gen(function* () {
            const confirmed = yield* Effect.sync(() =>
              window.confirm("Are you sure you want to delete this recipe?"),
            )
            if (!confirmed) return false
            yield* writeEvent(
              recipeDeleted(decodeRecipeId(id), yield* DateTime.now),
            )
            return true
          }).pipe(
            Effect.provideContext(context),
            Effect.catchCause((cause) =>
              Effect.as(Effect.logWarning(cause), false),
            ),
          ),
    ),
  )
}

/** Shares the recipe as an HTML file, or downloads it as YAML */
export class ExportRecipe extends Command.Service<ExportRecipe>()(
  "recipes/ExportRecipe",
  { args: { recipe: Recipe, format: Schema.Literals(["html", "yaml"]) } },
) {
  static readonly layer = this.toLayer(({ recipe, format }) =>
    Effect.sync(() =>
      format === "html"
        ? exportRecipeAsHtml(recipe)
        : exportRecipeAsYaml(recipe),
    ),
  )
}

/** Keeps the screen awake while subscribed, as while a recipe page is open.
 * Emits whether the browser granted the lock. */
export class ScreenWakeLock extends Query.StreamService<ScreenWakeLock>()(
  "recipes/ScreenWakeLock",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(() =>
    Stream.scoped(
      Stream.fromEffect(
        Effect.acquireRelease(
          Effect.tryPromise(() => navigator.wakeLock.request("screen")).pipe(
            Effect.option,
          ),
          (lock) =>
            Option.match(lock, {
              onNone: () => Effect.void,
              onSome: (lock) => Effect.promise(() => lock.release()),
            }),
        ),
      ).pipe(Stream.map(Option.isSome), Stream.concat(Stream.never)),
    ),
  )
}
