/**
 * What runs for the life of the app, outside any component: the recipe
 * extraction jobs, timer notifications, the install prompt, the dev seed, the
 * service worker, the system theme and the navigation bridge. The root
 * component provides it, on top of `AppServices`, so it lasts as long as the
 * app.
 */
import { Router } from "@effect/ui"
import { Effect, Layer, Stream } from "effect"
import { registerSW } from "virtual:pwa-register"
import { aiHelpersLayer } from "./ai/services/AiHelpers.ts"
import {
  syncServerImportsSetting,
  syncUrlChanges,
} from "./database/services/EventLog.ts"
import { seedDevData } from "./dev/services/seedDevRecipes.ts"
import { location, setNavigator } from "./lib/navigation.ts"
import { InstallPrompt } from "./pwa/services/installPrompt.ts"
import { RecipeExtractionManager } from "./recipes/services/RecipeExtractionManager.ts"
import {
  openAiApiKey,
  openAiApiUrl,
  openAiModel,
} from "./settings/services/Settings.ts"
import { TimerNotifications } from "./timers/services/TimerNotifications.ts"

// The seed reads every module's repo on load, so e2e tests that need a
// screen's data unloaded turn it off once the store is seeded.
const skipDevSeed =
  import.meta.env.DEV && localStorage.getItem("cheffect:skipDevSeed") === "1"

const DevSeed = Layer.effectDiscard(
  import.meta.env.DEV && !skipDevSeed
    ? seedDevData.pipe(Effect.tapCause(Effect.logWarning), Effect.forkScoped)
    : Effect.void,
)

// Extraction runs on the AI settings and the import server as they are, and
// starts over on new ones when they change, so a new key applies without a
// reload. Jobs are kept in IndexedDB, so one cut short runs again.
const Extraction = Layer.effectDiscard(
  openAiApiKey.changes.pipe(
    Stream.zipLatest(openAiModel.changes),
    Stream.zipLatest(openAiApiUrl.changes),
    Stream.zipLatest(syncServerImportsSetting.changes),
    Stream.zipLatest(syncUrlChanges),
    Stream.debounce("100 millis"),
    Stream.switchMap(() =>
      Stream.fromEffect(
        Layer.launch(
          RecipeExtractionManager.pipe(Layer.provide(aiHelpersLayer)),
        ).pipe(Effect.tapCause(Effect.logWarning), Effect.ignore),
      ),
    ),
    Stream.runDrain,
    Effect.tapCause(Effect.logWarning),
    Effect.forkScoped,
  ),
)
const ServiceWorker = Layer.effectDiscard(
  Effect.sync(() => {
    registerSW({ immediate: true })
  }),
)

// The page's background as sRGB hex, read from the `--background` token so
// the status bar always matches it. The token is oklch, which not every
// browser accepts in theme-color, so a canvas converts it.
const backgroundHex = () => {
  const context = document.createElement("canvas").getContext("2d")
  if (!context) return undefined
  context.fillStyle = getComputedStyle(document.documentElement)
    .getPropertyValue("--background")
    .trim()
  context.fillRect(0, 0, 1, 1)
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
  return `#${[red, green, blue].map((n) => n!.toString(16).padStart(2, "0")).join("")}`
}

const setThemeColor = (color: string) => {
  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement("meta")
    meta.setAttribute("name", "theme-color")
    document.head.appendChild(meta)
  }
  meta.setAttribute("content", color)
}

const SystemTheme = Layer.effectDiscard(
  Effect.acquireRelease(
    Effect.sync(() => {
      const matcher = window.matchMedia("(prefers-color-scheme: dark)")
      const listener = () => {
        document.documentElement.classList.toggle("dark", matcher.matches)
        const color = backgroundHex()
        if (color) setThemeColor(color)
      }
      matcher.addEventListener("change", listener)
      listener()
      return () => matcher.removeEventListener("change", listener)
    }),
    (remove) => Effect.sync(remove),
  ),
)

// Modules outside the component tree, such as a toast's "View" button or the
// AI assistant, navigate and read the location through `lib/navigation`.
// This connects it to the Router for the life of the app.
const Navigation = Layer.effectDiscard(
  Effect.gen(function* () {
    const router = yield* Router.Router
    const run = Effect.runForkWith(yield* Effect.context<never>())
    setNavigator((href, options) => {
      run(router.navigate(href, options))
    })
    yield* router.changes.pipe(
      Stream.runForEach(() =>
        Effect.sync(() =>
          location.set({
            pathname: window.location.pathname,
            search: window.location.search,
            href: window.location.pathname + window.location.search,
          }),
        ),
      ),
      Effect.forkScoped,
    )
  }),
)

export const AppLifetime = Layer.mergeAll(
  Navigation,
  Extraction,
  TimerNotifications,
  InstallPrompt,
  DevSeed,
  ServiceWorker,
  SystemTheme,
)
