import { test } from "node:test"
import * as assert from "node:assert/strict"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as Layer from "effect/Layer"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Reactivity from "effect/reactivity/Reactivity"
import {
  EventLogClient,
  journalDatabaseName,
} from "../src/database/services/EventLog.ts"
import {
  QueryBuilder,
  layerDatabase,
} from "../src/database/services/IndexedDb.ts"
import { GroceriesLayer } from "../src/groceries/services/Handlers.ts"
import { GroceryEvents } from "../src/groceries/services/Events.ts"
import { GroceryRepo } from "../src/groceries/services/Repo.ts"
import {
  addToGroceries,
  groceryItemAdd,
  groceryItemEdit,
} from "../src/groceries/services/runtime.ts"
import {
  defaultGrocerySelection,
  groceryCandidates,
  selectedGroceryItems,
} from "../src/groceries/services/candidates.ts"
import { GroceryItem, GroceryItemId } from "#domain/GroceryItem"
import {
  ExtractedRecipe,
  Ingredient,
  IngredientsComponent,
} from "#domain/Recipe"
import { generateUuidBytes } from "#domain/Id"
import { testIdentity } from "./harness/eventlog.ts"
import { layerFreshIndexedDb } from "./harness/indexeddb.ts"

// Every grocery submission is written, including one made while an earlier
// one is still writing. The writes live next to the runtime, away from the AI
// imports that can't load in node.

// The app's EventLog on fake-indexeddb, with the Groceries handlers and repo.
const layer = GroceryRepo.layer.pipe(
  Layer.provideMerge(EventLogClient.layer),
  Layer.provideMerge(
    EventLog.layer(EventLog.schema(GroceryEvents), GroceriesLayer).pipe(
      Layer.provide(
        EventJournal.layerIndexedDb({ database: journalDatabaseName }),
      ),
    ),
  ),
  Layer.provideMerge(Layer.effect(EventLog.Identity, testIdentity)),
  Layer.provideMerge(QueryBuilder.layer),
  Layer.provideMerge(layerDatabase),
  Layer.provideMerge(Reactivity.layer),
  Layer.provideMerge(layerFreshIndexedDb),
)

// The groceries once `submit` has settled: the names on the lists, and the
// aliases names resolve through.
const settled = <E>(
  submit: Effect.Effect<void, E, Layer.Success<typeof layer>>,
) =>
  Effect.gen(function* () {
    yield* submit
    return yield* Effect.all({
      names: GroceryRepo.use((repo) => repo.items).pipe(
        Effect.map((items) => items.map((item) => item.name).sort()),
      ),
      aliases: GroceryRepo.use((repo) => repo.aliases),
    })
  }).pipe(
    Effect.timeout("10 seconds"),
    Effect.provide(layer),
    Effect.runPromise,
  )

// The names of the items on the lists.
const addedNames = <E>(
  submit: Effect.Effect<void, E, Layer.Success<typeof layer>>,
) => settled(submit).then(({ names }) => names)

const item = (name: string) =>
  new GroceryItem({
    id: GroceryItemId.make(generateUuidBytes()),
    list: null,
    name,
    quantity: null,
    aisle: "Produce",
    recipeIds: null,
    completed: false,
    createdAt: DateTime.makeUnsafe(1000),
    updatedAt: DateTime.makeUnsafe(1000),
  })

const recipe = (title: string, ingredients: ReadonlyArray<string>) =>
  new ExtractedRecipe({
    title,
    imageUrl: null,
    prepTime: null,
    cookingTime: null,
    servings: null,
    ingredients: [
      new IngredientsComponent({
        name: "Ingredients",
        ingredients: ingredients.map(
          (name) => new Ingredient({ name, quantity: null, unit: null }),
        ),
      }),
    ],
    steps: [],
    sourceName: null,
  }).asRecipe()

const soup = recipe("Carrot soup", ["Carrots", "Onion", "Stock"])

test("adding a grocery item while the previous add is still writing keeps both", async () => {
  const added = await addedNames(
    Effect.all(
      [groceryItemAdd(item("Carrots")), groceryItemAdd(item("Milk"))],
      {
        concurrency: "unbounded",
        discard: true,
      },
    ),
  )
  assert.deepEqual(added, ["Carrots", "Milk"])
})

test("the ingredients picked from a recipe are added, except what's in the pantry", async () => {
  const groups = groceryCandidates([soup], {
    inPantry: (name) => name === "Stock",
    ticked: () => HashSet.empty(),
  })
  const picked = selectedGroceryItems(
    groups,
    defaultGrocerySelection(groups),
    null,
  )
  const added = await addedNames(addToGroceries(picked))
  assert.deepEqual(added, ["Carrots", "Onion"])
})

test("a user's rename pins the new name, and teaches no alias from the old one", async () => {
  const milk = item("Milk")
  const oatMilk = new GroceryItem({ ...milk, name: "Oat milk" })
  const { aliases } = await settled(
    Effect.gen(function* () {
      yield* groceryItemEdit({ previous: milk, item: oatMilk })
      // A change of case alone pins nothing.
      yield* groceryItemEdit({
        previous: oatMilk,
        item: new GroceryItem({ ...oatMilk, name: "oat milk" }),
      })
    }),
  )
  // "Oat milk" is pinned, and nothing leads from "Milk" to it.
  assert.deepEqual(aliases, new Map([["oat milk", null]]))
})
