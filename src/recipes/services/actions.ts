/**
 * Recipe writes the pages run through Commands. Each is a plain Effect over
 * the app's services; the AI ones provide `aiHelpersLayer` per run, so a
 * changed key or model applies to the next one.
 */
import { generateUuidBytes } from "#domain/Id"
import { Recipe, RecipeId, RecipeIdFromString } from "#domain/Recipe"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as HashSet from "effect/HashSet"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { AiHelpers, aiHelpersLayer } from "../../ai/services/AiHelpers.ts"
import { writeEvent } from "../../database/services/EventLog.ts"
import { navigate } from "../../lib/navigation.ts"
import { aiCountry } from "../../settings/services/Settings.ts"
import { toast } from "../../toasts/services/toast.ts"
import { withToast } from "../../toasts/services/withToast.ts"
import { RecipeEditEvent, RecipeEvent, recipeUpdate } from "./Events.ts"
import { RecipeExtractJobRepo } from "./ExtractJobRepo.ts"
import { recipesFromPaprika } from "./paprika.ts"
import { RecipeRepo } from "./Repo.ts"
import {
  importRecipes,
  setModifiedRecipe,
  showOriginalRecipes,
} from "./runtime.ts"

const recipeIdFromString = Schema.decodeSync(RecipeIdFromString)

const recipeEditRemove = (id: RecipeId) =>
  writeEvent(RecipeEditEvent.remove({ id }))

/** Queues a URL for extraction; `RecipeExtractionManager` picks it up */
export const createRecipeFromUrl = (url: string) =>
  RecipeExtractJobRepo.use((jobs) => jobs.add(url))

export const recipeFromImages = Effect.fnUntraced(
  function* (files: FileList) {
    const helpers = yield* AiHelpers
    const extracted = yield* helpers.recipesFromImages(files)
    const recipes = Array.map(extracted, (r) => r.asRecipe())
    for (const recipe of recipes) {
      yield* writeEvent(RecipeEvent.set(recipe))
    }
    return recipes
  },
  withToast((_) => ({
    loading: `Extracting recipe from images`,
    onExit(exit, toastId) {
      if (Exit.isFailure(exit)) {
        return toast.error("Failed to extract recipe", { id: toastId })
      }
      toast.success(
        `${exit.value.length > 1 ? "Recipes" : "Recipe"} extracted!`,
        {
          id: toastId,
          cancel: undefined,
          action: Array.isReadonlyArrayNonEmpty(exit.value)
            ? {
                label: "View",
                onClick() {
                  navigate(`/recipes/${exit.value[0]!.idString}`)
                },
              }
            : undefined,
        },
      )
    },
  })),
  Effect.provide(aiHelpersLayer),
)

export const discardModifiedRecipe = Effect.fnUntraced(function* (id: string) {
  yield* recipeEditRemove(recipeIdFromString(id))
  showOriginalRecipes.update(HashSet.remove(id))
})

export const saveModifiedRecipe = Effect.fnUntraced(function* (id: string) {
  const repo = yield* RecipeRepo
  const recipe = yield* repo.byId(id)
  const modified = yield* repo.editById(id)
  if (Option.isNone(recipe) || Option.isNone(modified)) return
  yield* writeEvent(
    recipeUpdate(
      new Recipe({
        ...recipe.value,
        ...modified.value,
        updatedAt: yield* DateTime.now,
      }),
    ),
  )
  yield* recipeEditRemove(recipe.value.id)
  showOriginalRecipes.update(HashSet.remove(id))
})

/** Saves the AI's edit as a new recipe and opens it */
export const newModifiedRecipe = Effect.fnUntraced(function* (id: string) {
  const repo = yield* RecipeRepo
  const recipe = yield* repo.byId(id)
  const modified = yield* repo.editById(id)
  if (Option.isNone(recipe) || Option.isNone(modified)) return
  const now = yield* DateTime.now
  const newRecipe = new Recipe({
    ...recipe.value,
    ...modified.value,
    id: RecipeId.make(generateUuidBytes()),
    createdAt: now,
    updatedAt: now,
  })
  yield* writeEvent(RecipeEvent.set(newRecipe))
  yield* recipeEditRemove(recipe.value.id)
  showOriginalRecipes.update(HashSet.remove(id))
  navigate(`/recipes/${newRecipe.idString}`)
})

export const importPaprika = Effect.fnUntraced(
  function* (file: File) {
    const buffer = yield* Effect.promise(() => file.arrayBuffer())
    const { recipes, photosLeftOut } = yield* recipesFromPaprika(
      new Uint8Array(buffer),
    )
    const added = yield* importRecipes(recipes)
    return {
      added: added.length,
      withoutPhoto: added.filter((r) => photosLeftOut.has(r.idString)).length,
    }
  },
  withToast((_) => ({
    loading: "Importing recipes from Paprika",
    onExit(exit, toastId) {
      if (Exit.isFailure(exit)) {
        return toast.error("Failed to import from Paprika", { id: toastId })
      }
      const { added, withoutPhoto } = exit.value
      toast.success(
        added === 0
          ? "No new recipes to import"
          : `Imported ${added} ${added === 1 ? "recipe" : "recipes"}`,
        {
          id: toastId,
          cancel: undefined,
          description:
            withoutPhoto === 0
              ? undefined
              : `${withoutPhoto} ${withoutPhoto === 1 ? "has" : "have"} no photo. Photos saved in Paprika aren't imported yet.`,
        },
      )
    },
  })),
)

/** Converts the ingredients for the country in Settings, as the AI's edit */
export const convertIngredients = Effect.fnUntraced(function* (recipe: Recipe) {
  const country = yield* aiCountry.get
  if (Option.isNone(country)) return
  const ai = yield* AiHelpers
  const converted = yield* ai.convertIngredients(recipe, country.value).pipe(
    withToast(() => ({
      loading: `Converting ingredients for ${recipe.title}`,
      onExit(exit, toastId) {
        if (Exit.isFailure(exit)) {
          return toast.error("Failed to convert ingredients", {
            id: toastId,
          })
        }
        toast.success("Ingredients converted!", {
          id: toastId,
          cancel: undefined,
          action: {
            label: "View",
            onClick() {
              navigate(`/recipes/${recipe.idString}`)
            },
          },
        })
      },
    })),
  )
  yield* setModifiedRecipe(recipe.idString, Option.some(converted))
}, Effect.provide(aiHelpersLayer))
