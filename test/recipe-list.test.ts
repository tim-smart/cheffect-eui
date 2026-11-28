import {
  ExtractedRecipe,
  Ingredient,
  IngredientsComponent,
  Recipe,
} from "#domain/Recipe"
import { SearchRecipes } from "#queries/recipes/SearchRecipes"
import {
  RecipeRepo,
  searchRecipes,
  type Recipes,
} from "../src/recipes/services/Repo.ts"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as assert from "node:assert/strict"
import { test } from "node:test"
test("the recipe list remains usable when edits fail to load", async () => {
  const recipe = new ExtractedRecipe({
    title: "Soup",
    imageUrl: null,
    prepTime: null,
    cookingTime: null,
    servings: null,
    ingredients: [],
    steps: [],
    sourceName: null,
  }).asRecipe()
  const repo = Layer.succeed(RecipeRepo, {
    stream: Stream.make({
      all: [recipe],
      byId: new Map([[recipe.idString, recipe]]),
    }),
    editsStream: Stream.die(new Error("Edits read failed")),
  } as unknown as RecipeRepo["Service"])
  const result = await SearchRecipes.use((search) =>
    Stream.runHead(search({ query: "" })),
  ).pipe(
    Effect.provide(SearchRecipes.layer.pipe(Layer.provide(repo))),
    Effect.runPromise,
  )
  assert.deepEqual(
    Option.map(result, ({ recipes }) => recipes),
    Option.some([recipe]),
  )
})

const makeRecipe = (
  title: string,
  options: {
    readonly ingredients?: ReadonlyArray<string>
    readonly createdAt?: number
    readonly deleted?: boolean
  } = {},
) => {
  const recipe = new ExtractedRecipe({
    title,
    imageUrl: null,
    prepTime: null,
    cookingTime: null,
    servings: null,
    ingredients: [
      new IngredientsComponent({
        name: "Main",
        ingredients: (options.ingredients ?? []).map(
          (name) => new Ingredient({ name, quantity: null, unit: null }),
        ),
      }),
    ],
    steps: [],
    sourceName: null,
  }).asRecipe()
  const createdAt = DateTime.makeUnsafe(options.createdAt ?? 0)
  return new Recipe({
    ...recipe,
    createdAt,
    deletedAt: options.deleted ? createdAt : null,
  })
}

const snapshot = (all: ReadonlyArray<Recipe>): Recipes => ({
  all,
  byId: new Map(all.map((recipe) => [recipe.idString, recipe])),
})

test("a search ranks title and ingredient matches, each in the sort order", () => {
  const soup = makeRecipe("Chicken soup")
  const curry = makeRecipe("Chicken curry", { ingredients: ["Chicken thigh"] })
  const bake = makeRecipe("chicken bake")
  const rice = makeRecipe("Fried rice", { ingredients: ["Diced CHICKEN"] })
  const stew = makeRecipe("Beef stew", { ingredients: ["Beef"] })
  const pie = makeRecipe("Chicken pie", { deleted: true })
  const recipes = snapshot([soup, curry, bake, rice, stew, pie])

  const titles = (query: string) =>
    searchRecipes(recipes, { query, sortBy: "title" }).map((r) => r.title)
  assert.deepEqual(titles(" Chicken "), [
    "Chicken curry",
    "chicken bake",
    "Chicken soup",
    "Fried rice",
  ])
  assert.deepEqual(titles(""), [
    "Beef stew",
    "chicken bake",
    "Chicken curry",
    "Chicken soup",
    "Fried rice",
  ])
})

test("a snapshot searched in one order still sorts by another", () => {
  const older = makeRecipe("Apple pie", { createdAt: 1 })
  const newer = makeRecipe("Banana bread", { createdAt: 2 })
  const recipes = snapshot([older, newer])

  const titles = (sortBy: "title" | "createdAt") =>
    searchRecipes(recipes, { query: "", sortBy }).map((r) => r.title)
  assert.deepEqual(titles("title"), ["Apple pie", "Banana bread"])
  assert.deepEqual(titles("createdAt"), ["Banana bread", "Apple pie"])
  assert.deepEqual(titles("title"), ["Apple pie", "Banana bread"])
})
