import { isAiEnabledChanges } from "@/services/AiHelpers"
import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"

const withContext = <R>() => Effect.context<R>()
/** Whether an OpenAI key is set, so the AI imports can run */
export class IsAiEnabled extends Query.StreamService<IsAiEnabled>()(
  "recipes/IsAiEnabled",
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
