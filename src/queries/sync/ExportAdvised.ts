import { Query } from "@effect/ui"
import { Effect, Schema } from "effect"
import type { AppServices } from "../../AppServices.ts"
import { exportAdvised } from "../../sync/services/sync.ts"

/**
 * Whether joining should offer an export first: unless sync is on,
 * connected, and has nothing left to upload, the device may hold the only
 * copy of something. Asked again each time the join dialog opens.
 */
export class ExportAdvised extends Query.Service<ExportAdvised>()(
  "sync/ExportAdvised",
  { success: Schema.Boolean, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) => () =>
        exportAdvised.pipe(
          Effect.orElseSucceed(() => true),
          Effect.provideContext(context),
        ),
    ),
  )
}
