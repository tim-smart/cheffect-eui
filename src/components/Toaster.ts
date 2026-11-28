import { Component, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide"
import { Icon } from "./Icon"
import { PressToast, Toasts } from "@/queries/Toasts"

const ToasterMessage = UiSchema.TaggedEnum({
  ClickedAction: { id: Schema.String },
  ClickedCancel: { id: Schema.String },
  ClickedClose: { id: Schema.String },
})

const ToasterNoDeps = Html.component({
  name: "Toaster",
  model: Schema.Null,
  message: ToasterMessage,
  queries: { toasts: { query: Toasts, args: () => ({}), restore: false } },
  restore: false,
}).make({
  init: () => null,
  update: {
    ClickedAction: ($, { id }) =>
      $.run(PressToast.make({ id, button: "action" })),
    ClickedCancel: ($, { id }) =>
      $.run(PressToast.make({ id, button: "cancel" })),
    ClickedClose: ($, { id }) =>
      $.run(PressToast.make({ id, button: "close" })),
  },
  view: (h) => {
    const toasts = AsyncResult.isSuccess(h.queries.toasts)
      ? h.queries.toasts.value
      : []
    // Above the tab bar on phones, in the corner on desktops
    return h.section
      .attr("aria-label", "Notifications")
      .attr("aria-live", "polite")
      .class(
        "fixed z-50 left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom)+5rem)] md:bottom-6 md:left-auto md:right-6 md:translate-x-0 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 pointer-events-none",
      )
      .children(
        toasts.map((entry) =>
          h.div
            .key(entry.id)
            .attr("role", entry.kind === "error" ? "alert" : "status")
            .class(
              "pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover text-popover-foreground p-4 shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200",
            )
            .children(
              entry.kind === "success" &&
                Icon(h, CircleCheck, { class: "size-4 mt-0.5 text-primary" }),
              entry.kind === "error" &&
                Icon(h, CircleAlert, {
                  class: "size-4 mt-0.5 text-destructive",
                }),
              entry.kind === "loading" &&
                Icon(h, LoaderCircle, {
                  class:
                    "size-4 mt-0.5 motion-safe:animate-spin text-muted-foreground",
                }),
              h.div
                .class("flex-1 min-w-0")
                .children(
                  h.p.class("text-sm font-medium").children(entry.title),
                  entry.description !== undefined &&
                    h.p
                      .class("mt-0.5 text-[13px] text-muted-foreground")
                      .children(entry.description),
                ),
              entry.cancelLabel !== undefined &&
                h.button
                  .attr("type", "button")
                  .class(
                    "shrink-0 rounded-md px-2 h-7 text-xs font-medium bg-muted hover:bg-muted/70 cursor-pointer",
                  )
                  .on("click", ToasterMessage.ClickedCancel({ id: entry.id }))
                  .children(entry.cancelLabel),
              entry.actionLabel !== undefined &&
                h.button
                  .attr("type", "button")
                  .class(
                    "shrink-0 rounded-md px-2 h-7 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer",
                  )
                  .on("click", ToasterMessage.ClickedAction({ id: entry.id }))
                  .children(entry.actionLabel),
              entry.kind !== "loading" &&
                h.button
                  .attr("type", "button")
                  .attr("aria-label", "Close")
                  .class(
                    "shrink-0 -m-1 p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer",
                  )
                  .on("click", ToasterMessage.ClickedClose({ id: entry.id }))
                  .children(Icon(h, X, { class: "size-3.5" })),
            ),
        ),
      )
  },
})

export const Toaster = ToasterNoDeps.pipe(
  Component.provide(Layer.mergeAll(Toasts.layer, PressToast.layer)),
)
