import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Schema } from "effect"
import { isAiEnabled } from "../../ai/services/AiHelpers.ts"
import { createRecipeFromUrl } from "../../recipes/services/actions.ts"
import { sharedUrl } from "../../recipes/services/shareTarget.ts"
import { AppRoute } from "../../routes.ts"

const withContext = <R>() => Effect.context<R>()
/**
 * Queues a link shared to the app, when the AI is set up; without it the
 * share is dropped, as the reference does
 */
export class ImportSharedUrl extends Command.Service<ImportSharedUrl>()(
  "recipes/ImportSharedUrl",
  { args: { url: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Effect.Services<typeof isAiEnabled>
        | Effect.Services<ReturnType<typeof createRecipeFromUrl>>
      >(),
      (context) =>
        ({ url }) =>
          isAiEnabled.pipe(
            Effect.flatMap((enabled) =>
              enabled ? createRecipeFromUrl(url) : Effect.void,
            ),
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}

const ImportRoute = AppRoute.subset(["Import"])

// Launches only focus an open window (`launch_handler` is `focus-existing`),
// so opening the app keeps the page the user is on. A share made while the
// app is open still has to reach this route. The launch that opened this
// document is routed by the browser already.
const openedWith = window.location.href
let opening = true
window.launchQueue?.setConsumer(({ targetURL }) => {
  const initial = opening && targetURL === openedWith
  opening = false
  if (targetURL === undefined || initial) return
  const url = new URL(targetURL)
  if (url.origin !== window.location.origin || url.pathname !== "/import") {
    return
  }
  // The router follows `popstate`, so this routes like a back or forward
  window.history.pushState(null, "", url.pathname + url.search)
  window.dispatchEvent(new PopStateEvent("popstate"))
})

const ImportPageMessage = UiSchema.TaggedEnum({ Imported: {} })

const toHome = Router.replace(AppRoute, AppRoute.Recipes()).pipe(Command.asNoop)

/**
 * The share target: queues the shared link for the extractor and goes home,
 * where the extraction shows its progress. Draws nothing.
 */
export const ImportPageNoDeps = Html.component({
  name: "ImportPage",
  props: Schema.Struct({ route: ImportRoute }),
  model: Schema.Null,
  message: ImportPageMessage,
}).make({
  init: ($) => {
    const { search } = $.props.route
    const params = new URLSearchParams()
    for (const key of ["title", "text", "url"] as const) {
      const value = search[key]
      if (value !== undefined) params.set(key, value)
    }
    const url = sharedUrl(params)
    return url === undefined
      ? $.set(null).run(toHome)
      : $.set(null).run(
          ImportSharedUrl.make({ url }).pipe(
            Command.map(() => ImportPageMessage.Imported()),
          ),
        )
  },
  update: {
    Imported: ($) => $.run(toHome),
  },
  head: () => [Head.title("Import recipe")],
  view: (h) => h.div.attr("hidden", ""),
})

export const ImportPage = ImportPageNoDeps.pipe(
  Component.provide(ImportSharedUrl.layer),
)
