import { Command, Query } from "@effect/ui"
import { Effect, Schema } from "effect"
import { pressToastButton, toast, toasts } from "@/lib/toast"

export const ToastEntry = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["default", "success", "error", "loading"]),
  title: Schema.String,
  description: Schema.UndefinedOr(Schema.String),
  actionLabel: Schema.UndefinedOr(Schema.String),
  cancelLabel: Schema.UndefinedOr(Schema.String),
})

/** The toasts on screen, posted by `lib/toast` from anywhere in the app */
export class Toasts extends Query.StreamService<Toasts>()("app/Toasts", {
  success: Schema.Array(ToastEntry),
}) {
  static readonly layer = this.toLayer(() => toasts.changes)
}

/** Presses a toast's action or cancel button, or closes it */
export class PressToast extends Command.Service<PressToast>()(
  "app/PressToast",
  {
    args: {
      id: Schema.String,
      button: Schema.Literals(["action", "cancel", "close"]),
    },
  },
) {
  static readonly layer = this.toLayer(({ id, button }) =>
    Effect.sync(() =>
      button === "close" ? toast.dismiss(id) : pressToastButton(id, button),
    ),
  )
}
