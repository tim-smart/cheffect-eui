import { Command, Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { pressToastButton, toastDismissed, toastLabels } from "@/lib/toast"

const ToastLabels = Schema.Struct({
  action: Schema.UndefinedOr(Schema.String),
  cancel: Schema.UndefinedOr(Schema.String),
})

/** The labels of each shown toast's buttons, by toast id */
export class ToastButtonLabels extends Query.StreamService<ToastButtonLabels>()(
  "app/ToastButtonLabels",
  { success: Schema.Record(Schema.String, ToastLabels) },
) {
  static readonly layer = this.toLayer(() =>
    toastLabels.changes.pipe(
      Stream.map((labels) => Object.fromEntries(labels)),
    ),
  )
}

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

/** Tells `lib/toast` the provider closed a toast, so its `onDismiss` runs */
export class DismissedToast extends Command.Service<DismissedToast>()(
  "app/DismissedToast",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id }) =>
    Effect.sync(() => toastDismissed(id)),
  )
}
