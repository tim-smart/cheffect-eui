/**
 * The app's services, built once for the life of the app: the EventLog and
 * IndexedDB store, every module's repo, the sync remote and the AI chat.
 * The root component provides them, and each page's Queries and Commands
 * read them from there. `main.ts` provides only the platform beneath them.
 */
import { Layer } from "effect"
import type * as KeyValueStore from "effect/persistence/KeyValueStore"
import { AiChatSession } from "./aiChat/services/AiChatService.ts"
import { AiChatRepo } from "./aiChat/services/Repo.ts"
import { EventLogServices, SyncRemote } from "./database/services/EventLog.ts"
import { GroceryRepo } from "./groceries/services/Repo.ts"
import { MealPlanRepo } from "./mealPlan/services/Repo.ts"
import { MenuRepo } from "./menus/services/Repo.ts"
import { RecipeExtractJobRepo } from "./recipes/services/ExtractJobRepo.ts"
import { RecipeRepo } from "./recipes/services/Repo.ts"
import { SettingsRepo } from "./settings/services/Repo.ts"
import { TimerRepo } from "./timers/services/Repo.ts"

// The meal plan and menus join the recipes, so they share its repo.
const Repos = Layer.mergeAll(
  SettingsRepo.layer,
  TimerRepo.layer,
  MealPlanRepo.layer,
  MenuRepo.layer,
  GroceryRepo.layer,
  AiChatRepo.layer,
  RecipeExtractJobRepo.layer,
).pipe(Layer.provideMerge(RecipeRepo.layer))

export const AppServices = Layer.mergeAll(
  AiChatSession.layer,
  SyncRemote.layer,
).pipe(Layer.provideMerge(Repos), Layer.provideMerge(EventLogServices))

/** What a Query or Command can capture: these, and the platform under them */
export type AppServices =
  Layer.Success<typeof AppServices> | KeyValueStore.KeyValueStore
