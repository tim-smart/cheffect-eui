import * as IndexedDb from "@effect/platform-browser/IndexedDb"
import * as IndexedDbDatabase from "@effect/platform-browser/IndexedDbDatabase"
import { IndexedDbTransaction } from "@effect/platform-browser/IndexedDbQueryBuilder"
import type * as IndexedDbTable from "@effect/platform-browser/IndexedDbTable"
import * as IndexedDbVersion from "@effect/platform-browser/IndexedDbVersion"
import type * as Arr from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Scheduler from "effect/Scheduler"
import {
  AiChatTurnsTable,
  AiMemoryEntriesTable,
} from "../../aiChat/services/Table.ts"
import {
  GroceryAisleOrdersTable,
  GroceryItemsTable,
  IngredientAislesTable,
  IngredientAliasesTable,
} from "../../groceries/services/Table.ts"
import * as Cell from "../../lib/Cell.ts"
import { TableChanges } from "../../lib/TableChanges.ts"
import {
  MealPlanDayNotesTable,
  MealPlanTable,
} from "../../mealPlan/services/Table.ts"
import {
  MenuDayNotesTable,
  MenuEntriesTable,
  MenusTable,
} from "../../menus/services/Table.ts"
import { RecipeExtractJobsTable } from "../../recipes/services/ExtractJobTable.ts"
import { RecipeEditsTable, RecipesTable } from "../../recipes/services/Table.ts"
import { SettingsTable } from "../../settings/services/Table.ts"
import { TimersTable } from "../../timers/services/Table.ts"

export const databaseName = "cheffect"

// All module tables and indexes share one database and schema version.
const v1Tables = [
  RecipeExtractJobsTable,
  RecipesTable,
  RecipeEditsTable,
  SettingsTable,
  TimersTable,
  MealPlanTable,
  MealPlanDayNotesTable,
  MenusTable,
  MenuEntriesTable,
  MenuDayNotesTable,
  GroceryItemsTable,
  IngredientAislesTable,
  GroceryAisleOrdersTable,
  AiMemoryEntriesTable,
  AiChatTurnsTable,
] as const

export class V1 extends IndexedDbVersion.make(...v1Tables) {}

// Version 2 is rows as `EventRow` writes them. The rows before carry
// last-writer-wins stamps and tombstones and belong to a store that no longer
// syncs, so the upgrade clears every synced table; importing an export from
// the old build brings the data back. Extract jobs are this device's own and
// stay. The upgrade also makes tabs still on the old build reload.
export class V2 extends IndexedDbVersion.make(...v1Tables) {}

// Version 3 adds the ingredient aliases.
export class V3 extends IndexedDbVersion.make(
  ...v1Tables,
  IngredientAliasesTable,
) {}

// Version 4 changes no table. Recipe snapshots reload only the records that
// tabs report through `TableChanges`, so a build that doesn't report must not
// write beside one that does; the upgrade makes tabs still on such a build
// close and reload. A change to what writers report needs a version too.
export class V4 extends IndexedDbVersion.make(
  ...v1Tables,
  IngredientAliasesTable,
) {}

const syncedTables = [
  "recipes",
  "recipeEdits",
  "settings",
  "timers",
  "mealPlan",
  "mealPlanDayNotes",
  "menus",
  "menuEntries",
  "menuDayNotes",
  "groceryItems",
  "ingredientAisles",
  "groceryAisleOrders",
  "aiMemoryEntries",
  "aiChatTurns",
] as const

export class Database extends IndexedDbDatabase.make(
  V1,
  Effect.fn(function* (api) {
    yield* api.createObjectStore("recipeExtractJobs")
    yield* api.createObjectStore("recipes")
    yield* api.createObjectStore("recipeEdits")
    yield* api.createObjectStore("settings")
    yield* api.createObjectStore("timers")
    yield* api.createObjectStore("mealPlan")
    yield* api.createObjectStore("mealPlanDayNotes")
    yield* api.createObjectStore("menus")
    yield* api.createObjectStore("menuEntries")
    yield* api.createIndex("menuEntries", "menuId")
    yield* api.createObjectStore("menuDayNotes")
    yield* api.createIndex("menuDayNotes", "menuId")
    yield* api.createObjectStore("groceryItems")
    yield* api.createObjectStore("ingredientAisles")
    yield* api.createObjectStore("groceryAisleOrders")
    yield* api.createObjectStore("aiMemoryEntries")
    yield* api.createObjectStore("aiChatTurns")
  }),
)
  .add(
    V2,
    Effect.fn(function* (_, api) {
      for (const table of syncedTables) yield* api.from(table).clear
    }),
  )
  .add(
    V3,
    Effect.fn(function* (_, api) {
      yield* api.createObjectStore("ingredientAliases")
    }),
  )
  .add(V4, () => Effect.void) {}

export type TableName = IndexedDbTable.TableName<
  IndexedDbVersion.Tables<typeof V4>
>
export type RowOf<Name extends TableName> = IndexedDbVersion.SchemaWithName<
  typeof V4,
  Name
>["Type"]

export const tableNames: ReadonlyArray<TableName> = Array.from(
  V4.tables.keys(),
) as Array<TableName>

// The database without any browser wiring, for tests and tools.
export const layerDatabase = Database.layer(databaseName)

export class QueryBuilder extends Context.Service<QueryBuilder>()(
  "cheffect/IndexedDb/QueryBuilder",
  { make: Database.getQueryBuilder },
) {
  // With the table changes its writers report, so a builder and the
  // snapshots reading through it always share one
  static readonly layer = Layer.mergeAll(
    Layer.effect(this, this.make),
    TableChanges.layer,
  )
}

// A handler's writes in one readwrite transaction over the tables, or in the
// transaction it already runs in. The EventLog's handler transaction runs a
// batch's handlers in one transaction over every table, and a handler opening
// its own there would let the batch's transaction commit early, while it waits
// on the new one.
export const withWriteTransaction =
  (db: QueryBuilder["Service"], tables: Arr.NonEmptyReadonlyArray<TableName>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.serviceOption(IndexedDbTransaction).pipe(
      Effect.flatMap((current) =>
        Option.isSome(current)
          ? effect
          : effect.pipe(db.withTransaction({ tables, mode: "readwrite" })),
      ),
    )

// Tab coordination
//
// Another tab opening a newer version (or rebuilding the database) sends this
// tab `versionchange`; the connection closes and the tab reloads so it never
// holds an old schema open. If this tab is the one that's blocked, it shows
// the "close other tabs" screen and keeps probing until the upgrade can go
// through, then reloads itself into a clean state.

/** Whether another tab holds the database back; the app shows a screen asking
 * to close it */
export const databaseBlocked: Cell.Cell<boolean> = Cell.of(false)

export const setDatabaseBlocked = (blocked: boolean) => {
  if (databaseBlocked.get() !== blocked) databaseBlocked.set(blocked)
}

const reload = () => {
  window.location.reload()
}

const isBlocked = (error: IndexedDbDatabase.IndexedDbDatabaseError) =>
  error.reason === "Blocked"

const closeAndReloadOnVersionChange = (
  db: IndexedDbDatabase.IndexedDbDatabase["Service"],
) =>
  Effect.sync(() => {
    const connection = db.database.current
    connection.onversionchange = () => {
      connection.close()
      reload()
    }
  })

const probeInterval = "1 second"

export const layerIndexedDb: Layer.Layer<
  IndexedDbDatabase.IndexedDbDatabase | IndexedDb.IndexedDb,
  IndexedDbDatabase.IndexedDbDatabaseError
> = Layer.effect(
  IndexedDbDatabase.IndexedDbDatabase,
  Effect.gen(function* () {
    // The migrations run inside the upgrade's transaction, which commits
    // once a task passes with nothing asked of it. The page's scheduler
    // slices work into tasks, so on a slow first load a migration could be
    // cut off; Effect's own scheduler keeps it within the transaction.
    const open = Layer.build(layerDatabase).pipe(
      Effect.map((context) =>
        Context.get(context, IndexedDbDatabase.IndexedDbDatabase),
      ),
      Effect.provideService(
        Scheduler.Scheduler,
        new Scheduler.MixedScheduler(),
      ),
    )

    const inner = yield* open.pipe(
      Effect.catchIf(isBlocked, () =>
        Effect.gen(function* () {
          setDatabaseBlocked(true)
          let stillBlocked = true
          while (stillBlocked) {
            yield* Effect.sleep(probeInterval)
            stillBlocked = yield* Effect.scoped(open).pipe(
              Effect.as(false),
              Effect.catchIf(isBlocked, () => Effect.succeed(true)),
            )
          }
          // The blocked open request may still complete and leave a stray
          // connection behind, so start over rather than reuse this tab.
          reload()
          return yield* Effect.never
        }),
      ),
    )
    yield* closeAndReloadOnVersionChange(inner)

    // `deleteDatabase` only reports "blocked" as a delay, so show the screen
    // when a rebuild takes longer than one probe interval.
    const rebuild = Effect.gen(function* () {
      const timer = yield* Effect.forkChild(
        Effect.sleep(probeInterval).pipe(
          Effect.andThen(Effect.sync(() => setDatabaseBlocked(true))),
        ),
      )
      yield* inner.rebuild.pipe(
        Effect.ensuring(
          Fiber.interrupt(timer).pipe(
            Effect.andThen(Effect.sync(() => setDatabaseBlocked(false))),
          ),
        ),
      )
      yield* closeAndReloadOnVersionChange(inner)
    })

    return IndexedDbDatabase.IndexedDbDatabase.of({ ...inner, rebuild })
  }),
).pipe(Layer.provideMerge(IndexedDb.layerWindow))
