/**
 * The app's toasts, drawn with the ui-kit `ToastProvider`. The provider owns
 * the list, the timers, the stacking and the ARIA. `ToastRelay`, inside its
 * closure, passes on what `toasts/services/toast` posts from anywhere in the app.
 */
import { ToastButtonLabels } from "#queries/toasts/ToastButtonLabels"
import { Command } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { pressToastButton, toastDismissed } from "../services/toast.ts"

import { Icon } from "#components/Icon"
import { Component, Subscription, UiSchema } from "@effect/ui"
import { ToastProvider } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide"
import { toastRequests } from "../services/toast.ts"

/** Presses a toast's action or cancel button */
export class PressToast extends Command.Service<PressToast>()(
  "app/PressToast",
  {
    args: {
      id: Schema.String,
      button: Schema.Literals(["action", "cancel"]),
    },
  },
) {
  static readonly layer = this.toLayer(({ id, button }) =>
    Effect.sync(() => pressToastButton(id, button)),
  )
}
/** Tells `toasts/services/toast` the provider closed a toast, so its `onDismiss` runs */
export class DismissedToast extends Command.Service<DismissedToast>()(
  "app/DismissedToast",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id }) =>
    Effect.sync(() => toastDismissed(id)),
  )
}

const ToastRelayMessage = UiSchema.TaggedEnum({
  PostedToast: {
    toast: Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      description: Schema.optional(Schema.String),
      type: Schema.String,
      timeout: Schema.Finite,
      priority: Schema.Literals(["low", "high"]),
    }),
  },
  ClosedToast: { id: Schema.String },
})

const ToastRelay = Html.component({
  name: "ToastRelay",
  model: Schema.Null,
  message: ToastRelayMessage,
  restore: false,
}).make({
  init: () => null,
  update: {
    PostedToast: ($, { toast }) =>
      $.send(ToastProvider, { _tag: "RequestedAdd", toast }),
    ClosedToast: ($, { id }) =>
      $.send(ToastProvider, { _tag: "RequestedClose", id }),
  },
  subscriptions: () => [
    Subscription.make(
      "toastRequests",
      toastRequests.pipe(
        Stream.map((request) =>
          request._tag === "Add"
            ? ToastRelayMessage.PostedToast({ toast: request.toast })
            : ToastRelayMessage.ClosedToast({ id: request.id }),
        ),
      ),
    ),
  ],
  view: (h) => h.span.attr("hidden", ""),
})

const ToasterMessage = UiSchema.TaggedEnum({
  ClickedToastAction: { id: Schema.String },
  ClickedToastCancel: { id: Schema.String },
  DismissedToast: { id: Schema.String },
})

const ToasterNoDeps = Html.component({
  name: "Toaster",
  model: Schema.Null,
  message: ToasterMessage,
  queries: {
    labels: { query: ToastButtonLabels, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => null,
  update: {
    ClickedToastAction: ($, { id }) =>
      $.run(PressToast.make({ id, button: "action" })),
    ClickedToastCancel: ($, { id }) =>
      $.run(PressToast.make({ id, button: "cancel" })),
    DismissedToast: ($, { id }) => $.run(DismissedToast.make({ id })),
  },
  view: (h) => {
    const labels = AsyncResult.isSuccess(h.queries.labels)
      ? h.queries.labels.value
      : {}
    return ToastProvider(h, {
      props: { limit: 4 },
      onEmit: { Dismissed: ({ id }) => ToasterMessage.DismissedToast({ id }) },
      view: (toasts) =>
        h.div(
          ToastRelay(h, { key: "relay" }),
          // Above the tab bar on phones, in the corner on desktops. The
          // viewport is a popover, so its box is reset here
          toasts
            .viewport(
              h.div.class(
                "toaster m-0 border-0 p-0 bg-transparent overflow-visible inset-auto fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom)+5rem)] md:bottom-6 md:left-auto md:right-6 md:translate-x-0 w-[calc(100%-2rem)] max-w-sm",
              ),
            )
            .children(
              h.div.class("flex flex-col-reverse gap-2").children(
                toasts.toasts.map((toast) => {
                  const buttons = labels[toast.id]
                  return toasts
                    .root({
                      element: h.div.class(
                        "outline-none motion-safe:transition-all motion-safe:duration-200 data-[starting-style]:opacity-0 data-[starting-style]:translate-y-2 data-[ending-style]:opacity-0 data-[limited]:hidden",
                      ),
                      toast,
                    })
                    .children(
                      toasts
                        .content({
                          element: h.div.class(
                            "flex items-start gap-3 rounded-xl border border-border bg-popover text-popover-foreground p-4 shadow-lg",
                          ),
                          toast,
                        })
                        .children(
                          toast.type === "success" &&
                            Icon(h, CircleCheck, {
                              class: "size-4 mt-0.5 text-primary",
                            }),
                          toast.type === "error" &&
                            Icon(h, CircleAlert, {
                              class: "size-4 mt-0.5 text-destructive",
                            }),
                          toast.type === "loading" &&
                            Icon(h, LoaderCircle, {
                              class:
                                "size-4 mt-0.5 motion-safe:animate-spin text-muted-foreground",
                            }),
                          h.div.class("flex-1 min-w-0").children(
                            toasts
                              .title({
                                element: h.p.class("text-sm font-medium"),
                                toast,
                              })
                              .children(toast.title ?? ""),
                            toast.description !== undefined &&
                              toasts
                                .description({
                                  element: h.p.class(
                                    "mt-0.5 text-[13px] text-muted-foreground",
                                  ),
                                  toast,
                                })
                                .children(toast.description),
                          ),
                          buttons?.cancel !== undefined &&
                            toasts
                              .action({
                                element: h.button.class(
                                  "shrink-0 rounded-md px-2 h-7 text-xs font-medium bg-muted hover:bg-muted/70 cursor-pointer",
                                ),
                                toast,
                              })
                              .on(
                                "click",
                                ToasterMessage.ClickedToastCancel({
                                  id: toast.id,
                                }),
                              )
                              .children(buttons.cancel),
                          buttons?.action !== undefined &&
                            toasts
                              .action({
                                element: h.button.class(
                                  "shrink-0 rounded-md px-2 h-7 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer",
                                ),
                                toast,
                              })
                              .on(
                                "click",
                                ToasterMessage.ClickedToastAction({
                                  id: toast.id,
                                }),
                              )
                              .children(buttons.action),
                          toast.type !== "loading" &&
                            toasts
                              .close({
                                element: h.button.class(
                                  "shrink-0 -m-1 p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer",
                                ),
                                toast,
                              })
                              .attr("aria-label", "Close")
                              .children(Icon(h, X, { class: "size-3.5" })),
                        ),
                    )
                }),
              ),
            ),
        ),
    })
  },
})

export const Toaster = ToasterNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ToastButtonLabels.layer,
      PressToast.layer,
      DismissedToast.layer,
    ),
  ),
)
