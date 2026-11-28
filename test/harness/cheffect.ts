import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Reactivity from "effect/reactivity/Reactivity"
import { AiChatLayer } from "../../src/aiChat/services/Handlers.ts"
import {
  CheffectEvents,
  journalDatabaseName,
} from "../../src/database/services/EventLog.ts"
import { GroceriesLayer } from "../../src/groceries/services/Handlers.ts"
import { exportAll } from "../../src/database/services/ExportFile.ts"
import {
  QueryBuilder,
  layerDatabase,
} from "../../src/database/services/IndexedDb.ts"
import { MealPlanLayer } from "../../src/mealPlan/services/Handlers.ts"
import { MenusLayer } from "../../src/menus/services/Handlers.ts"
import { RecipesLayer } from "../../src/recipes/services/Handlers.ts"
import { SettingsLayer } from "../../src/settings/services/Handlers.ts"
import { TimersLayer } from "../../src/timers/services/Handlers.ts"
import { testIdentity } from "./eventlog.ts"
import { layerFreshIndexedDb } from "./indexeddb.ts"

// The app's whole EventLog on a fresh fake-indexeddb: every group, every
// handler, the journal under its real name so the durability barrier finds
// it. Each `Effect.provide` builds a new, empty device.
export const layerCheffect = EventLog.layer(
  CheffectEvents,
  Layer.mergeAll(
    RecipesLayer,
    SettingsLayer,
    TimersLayer,
    MealPlanLayer,
    MenusLayer,
    GroceriesLayer,
    AiChatLayer,
  ),
).pipe(
  Layer.provide(EventJournal.layerIndexedDb({ database: journalDatabaseName })),
  Layer.provideMerge(Layer.effect(EventLog.Identity, testIdentity)),
  Layer.provideMerge(QueryBuilder.layer),
  Layer.provideMerge(layerDatabase),
  Layer.provideMerge(Reactivity.layer),
  Layer.provideMerge(layerFreshIndexedDb),
)

// What "Export all data" would write, by row kind.
export const exported = Effect.map(exportAll, (file) => {
  const rows: Record<string, Array<any>> = {}
  if (file.version === 2) {
    for (const { tag, row } of file.rows) (rows[tag] ??= []).push(row)
  }
  return rows
})

export const journalEntries = EventLog.EventLog.use((log) => log.entries)
