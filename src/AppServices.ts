/**
 * The app's services, built once for the life of the app: the EventLog and
 * IndexedDB store, every module's repo, the sync remote and the AI chat.
 * `main.ts` provides them to the root, and each page's Queries and Commands
 * read them from there.
 */
import * as BrowserKeyValueStore from "@effect/platform-browser/BrowserKeyValueStore"
import { ConfigProvider, Layer, Logger } from "effect"
import { AiChatSession } from "@/AiChat/AiChatService"
import { AiChatRepo } from "@/AiChat/Repo"
import { EventLogServices, SyncRemote } from "@/EventLog"
import { GroceryRepo } from "@/Groceries/Repo"
import { MealPlanRepo } from "@/MealPlan/Repo"
import { MenuRepo } from "@/Menus/Repo"
import { RecipeExtractJobRepo } from "@/RecipeExtractJobs/Repo"
import { RecipeRepo } from "@/Recipes/Repo"
import { SettingsRepo } from "@/Settings/Repo"
import { TimerRepo } from "@/Timers/Repo"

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
).pipe(
  Layer.provideMerge(Repos),
  Layer.provideMerge(EventLogServices),
  Layer.provideMerge(BrowserKeyValueStore.layerLocalStorage),
  Layer.provideMerge(
    Layer.mergeAll(
      ConfigProvider.layer(ConfigProvider.fromUnknown(import.meta.env)),
      Logger.layer([Logger.consolePretty(), Logger.tracerLogger]),
    ),
  ),
)

export type AppServices = Layer.Success<typeof AppServices>
