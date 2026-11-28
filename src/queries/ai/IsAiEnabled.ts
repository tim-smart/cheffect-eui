import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { isAiEnabledChanges } from "../../ai/services/AiHelpers.ts"

const withContext = <R>() => Effect.context<R>()
/** Whether an OpenAI key is set, so the AI helpers can run */
export class IsAiEnabled extends Query.StreamService<IsAiEnabled>()(
  "ai/IsAiEnabled",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Stream.Services<typeof isAiEnabledChanges>>(),
      (context) => () =>
        isAiEnabledChanges.pipe(Stream.orDie, Stream.provideContext(context)),
    ),
  )
}
