// First, so a share link leaves the address bar before the router reads it.
import "./Sync/sync"
import "./index.css"
import { Router } from "@effect/ui"
import { BrowserHost, BrowserRouter } from "@effect/ui/html"
import { Effect, Layer, Stream } from "effect"
import { App } from "./App"
import { AppLifetime } from "./AppLifetime"
import { AppServices } from "./AppServices"
import { location, setNavigator } from "./lib/navigation"
import { AppRoute } from "./routes"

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

const Main = Layer.mergeAll(
  BrowserHost.mount(
    App,
    Router.props(AppRoute),
    document.getElementById("root")!,
  ),
  Navigation,
  AppLifetime,
).pipe(Layer.provide([BrowserRouter.layer({ routes: AppRoute }), AppServices]))

Layer.launch(Main).pipe(Effect.runFork)
