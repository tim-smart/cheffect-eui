import { Query } from "@effect/ui"
import { Schema, Stream } from "effect"
import { toastLabels } from "../../toasts/services/toast.ts"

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
