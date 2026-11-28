import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { sharedUrl } from "@/lib/shareTarget"
import { ImportSharedUrl } from "@/queries/AddRecipe"
import { AppRoute } from "@/routes"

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
