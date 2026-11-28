import {
  ExtractedRecipe,
  Recipe,
  type RecipeChanges,
  RecipeIdFromString,
  SortByValue,
} from "#domain/Recipe"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import { writeEvent } from "../../database/services/EventLog.ts"
import * as Cell from "../../lib/Cell.ts"
import * as LocalSetting from "../../lib/LocalSetting.ts"
import { RecipeEditEvent, RecipeEvent } from "./Events.ts"
import {
  findRecipe,
  findRecipeEdit,
  recipeAsShown,
  RecipeRepo,
} from "./Repo.ts"

// Recipe reads and writes shared by every page and by the assistant. The
// repos read the EventLog's tables and follow its Reactivity, so a write or a
// sync shows in every stream at once.

/** Writes recipes as new `set` entries. A `set` replaces the whole recipe, so
 * one that already exists here is skipped, and importing the same file twice
 * changes nothing. */
export const importRecipes = Effect.fnUntraced(function* (
  recipes: ReadonlyArray<Recipe>,
) {
  const existing = yield* RecipeRepo.use((repo) => repo.current)
  const added: Array<Recipe> = []
  for (const recipe of recipes) {
    if (existing.byId.has(recipe.idString)) continue
    yield* writeEvent(RecipeEvent.set(recipe))
    added.push(recipe)
  }
  return added
})

/** Every recipe, deleted ones included, then every change */
export const recipesStream = RecipeRepo.useSync((_) => _.stream).pipe(
  Stream.unwrap,
)

/** The AI's pending edits, by recipe id, then every change */
export const recipeEditsStream = RecipeRepo.useSync((_) => _.editsStream).pipe(
  Stream.unwrap,
)

/** The recipe list's order, on this device */
export const recipeSortBySetting = LocalSetting.make({
  key: "cheffect:recipeSortBy",
  schema: SortByValue,
  defaultValue: () => "title" as const,
})

/** The recipes whose page shows the original rather than the AI's edit */
export const showOriginalRecipes: Cell.Cell<HashSet.HashSet<string>> = Cell.of(
  HashSet.empty<string>(),
)

/** The step each recipe page has selected, by recipe id, so the assistant
 * knows where the user is and coming back keeps the place */
export const recipeSelectedSteps: Cell.Cell<ReadonlyMap<string, number>> =
  Cell.of<ReadonlyMap<string, number>>(new Map())

export const recipeSelectedStep = (id: string) =>
  recipeSelectedSteps.get().get(id) ?? 0

/** The ingredients ticked off on each recipe page, by recipe id */
export const checkedIngredients: Cell.Cell<
  ReadonlyMap<string, HashSet.HashSet<string>>
> = Cell.of<ReadonlyMap<string, HashSet.HashSet<string>>>(new Map())

const recipeIdFromString = Schema.decodeSync(RecipeIdFromString)

/** Keeps the AI's suggested edit beside the recipe, or removes it with `None` */
export const setModifiedRecipe = (
  id: string,
  modified: Option.Option<ExtractedRecipe>,
) => {
  const recipeId = recipeIdFromString(id)
  return writeEvent(
    Option.match(modified, {
      onNone: () => RecipeEditEvent.remove({ id: recipeId }),
      onSome: (modified) =>
        RecipeEditEvent.set({
          id: recipeId,
          title: modified.title,
          imageUrl: modified.imageUrl,
          prepTime: modified.prepTime,
          cookingTime: modified.cookingTime,
          servings: modified.servings,
          ingredients: modified.ingredients,
          steps: modified.steps,
          sourceName: modified.sourceName,
        }),
    }),
  )
}

/** A recipe as its page shows it: the saved one, the one with the AI's edit
 * applied unless the user asked for the original, and whether there's an
 * edit. `None` when the recipe is missing, e.g. not synced yet. */
export const recipeForDisplayStream = (id: string) =>
  recipesStream.pipe(
    Stream.zipLatest(recipeEditsStream),
    Stream.zipLatest(showOriginalRecipes.changes),
    Stream.map(([[recipes, edits], originals]) =>
      Option.map(findRecipe(recipes, id), (original) => ({
        original,
        resolved: recipeAsShown(original, edits, HashSet.has(originals, id)),
        isModified: Option.isSome(findRecipeEdit(edits, id)),
      })),
    ),
  )

// Recipe reads and edits for the assistant. Reads return what the user sees on
// each recipe page, so the assistant works from the same version as the user.
export const assistantRecipes = Effect.gen(function* () {
  const repo = yield* RecipeRepo
  // A model response can suggest several edits at once. Each one reads the
  // pending edit after the previous one is written, so none is lost.
  const editLock = Semaphore.makeUnsafe(1)
  const asShown = Effect.map(repo.edits, (edits) => {
    const originals = showOriginalRecipes.get()
    return (recipe: Recipe) =>
      recipeAsShown(recipe, edits, HashSet.has(originals, recipe.idString))
  })
  return {
    search: (query: string) =>
      Effect.zipWith(
        repo.search({ query, sortBy: "title" }),
        asShown,
        (found, shown) => found.map(shown),
      ),
    byId: (id: string) =>
      Effect.zipWith(repo.byId(id), asShown, (found, shown) =>
        Option.map(found, shown),
      ),
    // Merges the changes into the pending edit, or starts one from the saved
    // recipe. "Show original" only previews, so a hidden pending edit is kept,
    // and the user is switched back to the edits to see the suggestion.
    // `false` when the recipe is missing.
    suggestEdit: (id: string, changes: RecipeChanges) =>
      Effect.gen(function* () {
        const recipe = yield* repo.byId(id)
        if (Option.isNone(recipe)) return false
        const pending = yield* repo.editById(id)
        const base = Option.getOrElse(pending, () => recipe.value)
        const { clear = [], ...set } = changes
        const edit = {
          id: recipe.value.id,
          title: base.title,
          imageUrl: base.imageUrl,
          prepTime: base.prepTime,
          cookingTime: base.cookingTime,
          servings: base.servings,
          ingredients: base.ingredients,
          steps: base.steps,
          sourceName: base.sourceName,
          ...set,
        }
        for (const field of clear) edit[field] = null
        yield* writeEvent(RecipeEditEvent.set(edit))
        showOriginalRecipes.update(HashSet.remove(recipe.value.idString))
        return true
      }).pipe(editLock.withPermits(1)),
  } as const
})
