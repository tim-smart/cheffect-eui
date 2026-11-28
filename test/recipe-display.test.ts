import { test } from "node:test"
import * as assert from "node:assert/strict"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { ExtractedRecipe, RecipeEdit } from "#domain/Recipe"
import { recipeForDisplayStream } from "../src/recipes/services/runtime.ts"
import {
  RecipeRepo,
  type RecipeEdits,
  type Recipes,
} from "../src/recipes/services/Repo.ts"

test("an edited recipe waits for edits to load instead of displaying the original", async () => {
  const original = new ExtractedRecipe({
    title: "Original soup",
    imageUrl: "https://example.com/original.jpg",
    prepTime: null,
    cookingTime: null,
    servings: null,
    ingredients: [],
    steps: [],
    sourceName: null,
  }).asRecipe()
  const edit = RecipeEdit.make({
    ...original,
    title: "Converted soup",
    imageUrl: null,
  })

  // The recipes load at once and the edits a few turns later, as IDB reads
  // can finish in either order. No browser or clock is involved.
  let editsLoaded = false
  const recipes: Recipes = {
    all: [original],
    byId: new Map([[original.idString, original]]),
  }
  const edits: RecipeEdits = new Map([[original.idString, edit]])
  const repo = Layer.succeed(RecipeRepo, {
    stream: Stream.make(recipes),
    editsStream: Stream.fromEffect(
      Effect.gen(function* () {
        for (let i = 0; i < 10; i++) yield* Effect.yieldNow
        editsLoaded = true
        return edits
      }),
    ),
  } as unknown as RecipeRepo["Service"])

  const first = await Stream.runHead(
    recipeForDisplayStream(original.idString),
  ).pipe(Effect.provide(repo), Effect.runPromise)

  assert.equal(editsLoaded, true, "nothing is displayed before the edits load")
  assert.deepEqual(
    Option.map(Option.flatten(first), ({ resolved, isModified }) => ({
      title: resolved.title,
      imageUrl: resolved.imageUrl,
      isModified,
    })),
    Option.some({ title: "Converted soup", imageUrl: null, isModified: true }),
  )
})
