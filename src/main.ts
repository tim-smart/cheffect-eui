// First, so a share link leaves the address bar before the router reads it.
import "./sync/services/sync.ts"
import "./index.css"
import { Router } from "@effect/ui"
import { BrowserHost, BrowserRouter } from "@effect/ui/html"
import * as BrowserKeyValueStore from "@effect/platform-browser/BrowserKeyValueStore"
import { ConfigProvider, Effect, Layer, Logger } from "effect"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

// The entry provides only the platform: the router, local storage, config
// and logging. The root component provides the app's own services.
const Platform = Layer.mergeAll(
  BrowserRouter.layer({ routes: AppRoute }),
  BrowserKeyValueStore.layerLocalStorage,
  ConfigProvider.layer(ConfigProvider.fromUnknown(import.meta.env)),
  Logger.layer([Logger.consolePretty(), Logger.tracerLogger]),
)

const Main = BrowserHost.mount(
  App,
  Router.props(AppRoute),
  document.getElementById("root")!,
).pipe(Layer.provide(Platform))

Layer.launch(Main).pipe(Effect.runFork)
